if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: phase2-entitlements.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import { randomUUID } from "node:crypto";
import { prisma } from "../src/config/database";
import { env } from "../src/config/env";
import { billingService } from "../src/services/billing.service";
import { entitlementService } from "../src/services/entitlement.service";
import { applicationService } from "../src/services/application.service";
import { jobService } from "../src/services/job.service";
import { talentService } from "../src/services/talent.service";
import { messageService } from "../src/services/message.service";
import { profileService } from "../src/services/profile.service";
import { adminService } from "../src/services/admin.service";
import { authService } from "../src/services/auth.service";
import { jobSeekerJobService } from "../src/services/jobSeekerJob.service";
import { employerApplicationService } from "../src/services/employerApplication.service";
import { savePrivateFile } from "../src/utils/storage";
import { hashPassword } from "../src/utils/password";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`TEST FAILED: ${msg}`);
}

async function run() {
  const results: string[] = [];

  // Create isolated test actors cleanly
  const pwHash = await hashPassword(randomUUID());

  const adminUser = await prisma.user.create({
    data: {
      fullName: "Iso Admin",
      email: `iso_admin_${Date.now()}@test.local`,
      passwordHash: pwHash,
      role: "ADMIN",
      status: "ACTIVE",
      isVerified: true,
      emailVerified: true,
      adminProfile: { create: { designation: "Admin" } },
    },
  });

  const employerUser = await prisma.user.create({
    data: {
      fullName: "Iso Employer",
      email: `iso_emp_${Date.now()}@test.local`,
      passwordHash: pwHash,
      role: "EMPLOYER",
      status: "ACTIVE",
      isVerified: true,
      emailVerified: true,
      employerProfile: {
        create: {
          organizationName: "Iso Medical Center",
          organizationType: "Hospital",
          city: "Kochi",
          state: "Kerala",
          country: "India",
          verificationStatus: "VERIFIED",
        },
      },
    },
    include: { employerProfile: true },
  });
  const empProfileId = employerUser.employerProfile!.id;

  const employerStarterUser = await prisma.user.create({
    data: {
      fullName: "Iso Starter Employer",
      email: `iso_emp_starter_${Date.now()}@test.local`,
      passwordHash: pwHash,
      role: "EMPLOYER",
      status: "ACTIVE",
      isVerified: true,
      emailVerified: true,
      employerProfile: {
        create: {
          organizationName: "Starter Clinic",
          organizationType: "Clinic",
          city: "Kochi",
          state: "Kerala",
          country: "India",
          verificationStatus: "VERIFIED",
        },
      },
    },
    include: { employerProfile: true },
  });

  // Create 15 published eligible jobs
  const jobIds: string[] = [];
  const deadline = new Date(Date.now() + 30 * 86400 * 1000);
  for (let i = 0; i < 15; i++) {
    const j = await prisma.job.create({
      data: {
        employerId: empProfileId,
        title: `Concurrent Nursing Role ${i + 1}`,
        specialty: "Nursing",
        description: "Full healthcare ICU nursing responsibilities across shifts.",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        vacancies: 5,
        status: "PUBLISHED",
        publishedAt: new Date(),
        applicationDeadline: deadline,
      },
    });
    jobIds.push(j.id);
  }

  const makeSeeker = async (tag: string) => {
    const u = await prisma.user.create({
      data: {
        fullName: `Seeker ${tag}`,
        email: `iso_js_${tag}_${Date.now()}@test.local`,
        passwordHash: pwHash,
        role: "JOB_SEEKER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        jobSeekerProfile: {
          create: {
            designation: "ICU Nurse",
            specialty: "Nursing",
            city: "Kochi",
            state: "Kerala",
            country: "India",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { jobSeekerProfile: true },
    });
    const stored = await savePrivateFile({
      folder: "resumes",
      ownerId: u.jobSeekerProfile!.id,
      originalName: "cv.pdf",
      buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"),
      extension: "pdf",
    });
    const resRow = await prisma.resume.create({
      data: {
        jobSeekerId: u.jobSeekerProfile!.id,
        name: "Default CV",
        fileName: stored.safeFileName,
        storagePath: stored.storagePath,
        mimeType: "application/pdf",
        fileSize: 40,
        isDefault: true,
      },
    });
    return { ...u, defaultResumeId: resRow.id };
  };

  const js1 = await makeSeeker("conc");
  const js2 = await makeSeeker("edge");
  const js3 = await makeSeeker("prem");

  const basicPlan = await prisma.membershipPlan.findUniqueOrThrow({
    where: { code: "job-seeker-basic" },
  });
  const premiumPlan = await prisma.membershipPlan.findUniqueOrThrow({
    where: { code: "job-seeker-premium" },
  });
  const starterEmpPlan = await prisma.membershipPlan.findUniqueOrThrow({
    where: { code: "employer-starter" },
  });

  // TEST 1: Unsubscribed users fail-closed while retaining browsing
  const unsubEnt = await entitlementService.getEffectiveEntitlements(js1.id);
  assert(
    !unsubEnt.hasActivePlan &&
      unsubEnt.applicationLimit === 0 &&
      !unsubEnt.isUnlimitedApplications &&
      !unsubEnt.chatAccess,
    "Unsubscribed user must fail closed"
  );
  let blockedApply = false;
  try {
    await applicationService.applyForJob(js1.id, {
      jobId: jobIds[0],
      resumeId: js1.defaultResumeId,
    });
  } catch (e: unknown) {
    blockedApply = (e as { statusCode?: number }).statusCode === 403;
  }
  assert(blockedApply, "Unsubscribed Job Seeker apply must return 403");
  const browseJobs = await jobSeekerJobService.getJobs({ page: 1, limit: 5 });
  assert(browseJobs.jobs.length > 0, "Unsubscribed user must retain job browsing");
  results.push("1. Fail-closed unsubscribed entitlements + basic browsing preserved");

  // TEST 2: 15 concurrent applications on a 10-application plan -> 10 succeed, 5 rejected
  await billingService.testCheckout(js1.id, { planId: basicPlan.id, mode: "NEW" });
  const concSettled = await Promise.allSettled(
    jobIds.map((jobId) =>
      applicationService.applyForJob(js1.id, {
        jobId,
        resumeId: js1.defaultResumeId,
      })
    )
  );
  const concSucceeded = concSettled.filter((r) => r.status === "fulfilled").length;
  const concFailed = concSettled.filter((r) => r.status === "rejected").length;
  const js1EntAfter = await entitlementService.getEffectiveEntitlements(js1.id);
  const js1AppCount = await prisma.jobApplication.count({
    where: { jobSeekerId: js1.jobSeekerProfile!.id },
  });
  assert(
    concSucceeded === 10 &&
      concFailed === 5 &&
      js1EntAfter.applicationsUsed === 10 &&
      js1EntAfter.applicationsRemaining === 0 &&
      js1AppCount === 10,
    `Concurrency failed: ok=${concSucceeded}, fail=${concFailed}, used=${js1EntAfter.applicationsUsed}, dbCount=${js1AppCount}`
  );
  results.push("2. 15 concurrent applications on 10-limit plan -> exact 10 ok, 5 rejected, applicationsUsed=10");

  // TEST 3: Duplicate / failed applications do not consume quota, withdrawal keeps applicationsUsed=1
  await billingService.testCheckout(js2.id, { planId: basicPlan.id, mode: "NEW" });
  const appA = await applicationService.applyForJob(js2.id, {
    jobId: jobIds[0],
    resumeId: js2.defaultResumeId,
  });
  let dupRejected = false;
  try {
    await applicationService.applyForJob(js2.id, {
      jobId: jobIds[0],
      resumeId: js2.defaultResumeId,
    });
  } catch (e: unknown) {
    dupRejected = (e as { statusCode?: number }).statusCode === 409;
  }
  assert(dupRejected, "Duplicate apply should throw 409");
  let badResumeRejected = false;
  try {
    await applicationService.applyForJob(js2.id, {
      jobId: jobIds[1],
      resumeId: randomUUID(),
    });
  } catch {
    badResumeRejected = true;
  }
  assert(badResumeRejected, "Invalid resume apply must fail");
  await applicationService.withdrawApplication(js2.id, appA.id);
  const js2EntAfter = await entitlementService.getEffectiveEntitlements(js2.id);
  assert(
    js2EntAfter.applicationsUsed === 1 && js2EntAfter.applicationsRemaining === 9,
    `Quota mismatch after dup/fail/withdraw: used=${js2EntAfter.applicationsUsed}`
  );
  results.push("3. Duplicate/failed applications rollback quota; withdrawal keeps applicationsUsed=1");

  // TEST 4: Unlimited plan
  await billingService.testCheckout(js3.id, { planId: premiumPlan.id, mode: "NEW" });
  for (let i = 0; i < 12; i++) {
    await applicationService.applyForJob(js3.id, {
      jobId: jobIds[i],
      resumeId: js3.defaultResumeId,
    });
  }
  const js3Ent = await entitlementService.getEffectiveEntitlements(js3.id);
  assert(
    js3Ent.isUnlimitedApplications && js3Ent.applicationsRemaining === null,
    "Unlimited premium plan must show applicationsRemaining=null"
  );
  results.push("4. Unlimited Premium plan allowed 12 applications with null remaining");

  // TEST 5: Concurrent renewals, idempotency, deferred upgrade
  const renewBurst = await Promise.allSettled(
    Array.from({ length: 5 }, () =>
      billingService.testCheckout(js2.id, { planId: basicPlan.id, mode: "RENEW" })
    )
  );
  const renewOk = renewBurst.filter((r) => r.status === "fulfilled").length;
  const renewFail = renewBurst.filter((r) => r.status === "rejected").length;
  const js2ScheduledCount = await prisma.subscription.count({
    where: { userId: js2.id, status: "SCHEDULED" },
  });
  assert(
    renewOk === 1 && renewFail === 4 && js2ScheduledCount === 1,
    `Concurrent renewals failed: ok=${renewOk}, fail=${renewFail}, scheduled=${js2ScheduledCount}`
  );
  const idemKey = `idem-${randomUUID()}`;
  const firstPay = await billingService.testCheckout(employerStarterUser.id, {
    planId: starterEmpPlan.id,
    mode: "NEW",
    idempotencyKey: idemKey,
  });
  const replayPay = await billingService.testCheckout(employerStarterUser.id, {
    planId: starterEmpPlan.id,
    mode: "NEW",
    idempotencyKey: idemKey,
  });
  assert(!firstPay.idempotentReplay && replayPay.idempotentReplay, "Idempotent replay check failed");
  let upgradeBlocked = false;
  try {
    await billingService.testCheckout(js2.id, { planId: premiumPlan.id, mode: "RENEW" });
  } catch (e: unknown) {
    upgradeBlocked = (e as { statusCode?: number }).statusCode === 409;
  }
  assert(upgradeBlocked, "Early upgrade before expiry must remain deferred (409)");
  results.push("5. Concurrent renewal race blocked (1 ok / 4 rejected), idempotency replay & deferred upgrade verified");

  // TEST 6: Immutable subscription benefit snapshot after Admin edit
  await adminService.updatePlan(adminUser.id, basicPlan.id, {
    price: 399,
    applicationLimit: 2,
    chatAccess: false,
  });
  const js2EntAfterAdminEdit = await entitlementService.getEffectiveEntitlements(js2.id);
  assert(
    js2EntAfterAdminEdit.applicationLimit === 10 &&
      js2EntAfterAdminEdit.chatAccess === true &&
      js2EntAfterAdminEdit.pricePaid === 299,
    "Admin edit leaked into existing subscriber snapshot!"
  );
  await adminService.updatePlan(adminUser.id, basicPlan.id, {
    price: 299,
    applicationLimit: 10,
    chatAccess: true,
  });
  results.push("6. Immutable subscription snapshot preserved after Admin plan edit");

  // TEST 7: Job quota reservation ledger & idempotency
  const draftJob = await jobService.createJob(employerStarterUser.id, {
    title: "Clinic Staff Nurse",
    specialty: "Nursing",
    description: "Draft job description exceeding twenty characters.",
    jobType: "FULL_TIME",
    workMode: "ON_SITE",
    country: "India",
    state: "Kerala",
    city: "Kochi",
    vacancies: 2,
    responsibilities: [{ description: "Patient triage" }],
    qualifications: [{ qualification: "B.Sc Nursing", isRequired: true }],
    skills: [{ name: "ICU", isRequired: true }],
    benefits: [{ description: "Insurance" }],
  });
  let starterEnt = await entitlementService.getEffectiveEntitlements(employerStarterUser.id);
  assert(starterEnt.jobPostsUsed === 0 && starterEnt.jobPostsReserved === 0, "Draft must consume 0 quota");

  await prisma.$transaction((tx) =>
    entitlementService.reserveJobQuota(tx, employerStarterUser.id, draftJob.id)
  );
  starterEnt = await entitlementService.getEffectiveEntitlements(employerStarterUser.id);
  assert(starterEnt.jobPostsReserved === 1 && starterEnt.jobPostsRemaining === 2, "Reserve failed");

  let dupResBlocked = false;
  try {
    await prisma.$transaction((tx) =>
      entitlementService.reserveJobQuota(tx, employerStarterUser.id, draftJob.id)
    );
  } catch {
    dupResBlocked = true;
  }
  assert(dupResBlocked, "Duplicate active reservation must fail");

  const rel1 = await prisma.$transaction((tx) => entitlementService.releaseJobReservation(tx, draftJob.id));
  const rel2 = await prisma.$transaction((tx) => entitlementService.releaseJobReservation(tx, draftJob.id));
  starterEnt = await entitlementService.getEffectiveEntitlements(employerStarterUser.id);
  assert(!rel1.alreadyReleased && rel2.alreadyReleased && starterEnt.jobPostsReserved === 0, "Release idempotency failed");

  const res2 = await prisma.$transaction((tx) =>
    entitlementService.reserveJobQuota(tx, employerStarterUser.id, draftJob.id)
  );
  assert(res2.reservation.attemptNumber === 2, "Resubmission should create attemptNumber=2");
  const fin1 = await prisma.$transaction((tx) => entitlementService.finalizeJobReservation(tx, draftJob.id));
  const fin2 = await prisma.$transaction((tx) => entitlementService.finalizeJobReservation(tx, draftJob.id));
  starterEnt = await entitlementService.getEffectiveEntitlements(employerStarterUser.id);
  assert(!fin1.alreadyFinalized && fin2.alreadyFinalized && starterEnt.jobPostsUsed === 1 && starterEnt.jobPostsReserved === 0, "Finalize idempotency failed");

  // TEST 8: Capability & expiry gates
  let starterTalentBlocked = false;
  try {
    await talentService.searchTalent(employerStarterUser.id, {});
  } catch (e: unknown) {
    starterTalentBlocked = (e as { statusCode?: number }).statusCode === 403;
  }
  assert(starterTalentBlocked, "Starter employer must not access talent search (403)");

  let starterChatBlocked = false;
  try {
    await messageService.createOrGetConversation(employerStarterUser.id, {
      participantId: js1.id,
    });
  } catch (e: unknown) {
    starterChatBlocked = (e as { statusCode?: number }).statusCode === 403;
  }
  assert(starterChatBlocked, "Starter employer must not initiate chat (403)");

  let basicPortfolioBlocked = false;
  try {
    await profileService.updateProfile(js1.id, { visibleToEmployers: true });
  } catch (e: unknown) {
    basicPortfolioBlocked = (e as { statusCode?: number }).statusCode === 403;
  }
  assert(basicPortfolioBlocked, "Job Seeker Basic must not enable portfolio visibility (403)");

  await prisma.subscription.updateMany({
    where: { userId: js2.id },
    data: { endsAt: new Date(Date.now() - 60000) },
  });
  let expiredApplyBlocked = false;
  try {
    await applicationService.applyForJob(js2.id, {
      jobId: jobIds[4],
      resumeId: js2.defaultResumeId,
    });
  } catch (e: unknown) {
    expiredApplyBlocked = (e as { statusCode?: number }).statusCode === 403;
  }
  assert(expiredApplyBlocked, "Expired subscription must block job application (403)");
  results.push("8. Capability gates (talent search, chat, portfolio) and expiry enforcement verified");

  // TEST 9: Test subscriptions MUST NOT grant production permissions
  const prevEnv = env.NODE_ENV;
  (env as { NODE_ENV: string }).NODE_ENV = "production";
  try {
    const prodEnt = await entitlementService.getEffectiveEntitlements(js3.id);
    assert(!prodEnt.hasActivePlan, "TEST_GATEWAY subscription leaked into production mode!");
    let prodCheckoutBlocked = false;
    try {
      await billingService.testCheckout(js3.id, { planId: premiumPlan.id });
    } catch (e: unknown) {
      prodCheckoutBlocked = (e as { statusCode?: number }).statusCode === 403;
    }
    assert(prodCheckoutBlocked, "testCheckout must be rejected with 403 in production mode");
  } finally {
    (env as { NODE_ENV: string }).NODE_ENV = prevEnv;
  }
  results.push("9. Test subscriptions & testCheckout strictly isolated from production mode");

  // TEST 10: Null passwordHash rejection & regressions
  const phoneOnlyUser = await prisma.user.create({
    data: {
      fullName: "Legacy Null PW",
      email: `nullpw_${Date.now()}@test.local`,
      passwordHash: null,
      role: "JOB_SEEKER",
      status: "ACTIVE",
    },
  });
  let nullPwRejected = false;
  try {
    await authService.login({
      email: phoneOnlyUser.email!,
      password: randomUUID(),
      role: "JOB_SEEKER",
    });
  } catch (e: unknown) {
    nullPwRejected = (e as { statusCode?: number }).statusCode === 401;
  }
  assert(nullPwRejected, "Null passwordHash user must return safe 401");

  const prof = await profileService.getProfile(js1.id);
  const empApps = await employerApplicationService.listApplications(employerUser.id, {});
  assert(prof.id === js1.jobSeekerProfile!.id && empApps.total >= 10, "Regression check failed");
  results.push("10. Null passwordHash rejected cleanly (401) & profile/candidate regressions passed");

  console.log("ISOLATED_PHASE2_TESTS_PASSED:");
  for (const r of results) console.log(" -", r);
}

run()
  .catch((err) => {
    console.error("ISOLATED_TEST_FAILURE:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(process.exitCode || 0);
  });


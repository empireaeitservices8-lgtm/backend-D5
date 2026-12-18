if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: phase3-job-approval.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import { randomUUID } from "node:crypto";
import { prisma } from "../src/config/database";
import { billingService } from "../src/services/billing.service";
import { entitlementService } from "../src/services/entitlement.service";
import { jobService } from "../src/services/job.service";
import { jobRepository } from "../src/repositories/job.repository";
import { jobValidator } from "../src/validators/job.validator";
import { jobSeekerJobService } from "../src/services/jobSeekerJob.service";
import { applicationService } from "../src/services/application.service";
import { savedJobService } from "../src/services/savedJob.service";
import { contentService } from "../src/services/content.service";
import { adminService } from "../src/services/admin.service";
import { savePrivateFile } from "../src/utils/storage";
import { hashPassword } from "../src/utils/password";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`PHASE 3 TEST FAILED: ${msg}`);
}

const baseJobInput = (title: string, overrides: Record<string, unknown> = {}) => ({
  title,
  specialty: "Critical Care",
  department: "ICU",
  description:
    "Full-time specialist role in tertiary critical care unit with modern monitoring.",
  jobType: "FULL_TIME",
  workMode: "ON_SITE",
  country: "India",
  state: "Kerala",
  city: "Kochi",
  experienceMin: 2,
  experienceMax: 6,
  salaryMin: 45000,
  salaryMax: 75000,
  salaryPeriod: "MONTHLY",
  currency: "INR",
  showSalary: true,
  vacancies: 2,
  isUrgent: false,
  responsibilities: [{ description: "Monitor ICU patient care plans" }],
  qualifications: [{ qualification: "B.Sc Nursing / MD", isRequired: true }],
  certifications: [{ name: "ACLS", isRequired: true }],
  skills: [{ name: "Critical Care", isRequired: true }],
  benefits: [{ description: "Medical Insurance" }],
  ...overrides,
});

async function expectErrorStatus(
  fn: () => Promise<unknown>,
  expectedStatus: number | number[],
  label: string
) {
  const allowed = Array.isArray(expectedStatus)
    ? expectedStatus
    : [expectedStatus];
  try {
    await fn();
  } catch (err: unknown) {
    const code =
      (err as { statusCode?: number; name?: string }).statusCode ??
      ((err as { name?: string }).name === "ZodError" ? 400 : undefined);
    if (code && allowed.includes(code)) return err;
    throw new Error(
      `${label}: expected HTTP status ${allowed.join("/")}, got ${code ?? "none"} (${err instanceof Error ? err.message : String(err)})`
    );
  }
  throw new Error(`${label}: expected error (${allowed.join("/")}) but succeeded`);
}

async function run() {
  const passed: string[] = [];
  const pwHash = await hashPassword(randomUUID());
  const tag = Date.now();

  const starterEmpPlan = await prisma.membershipPlan.findUnique({
    where: { code: "employer-starter" },
  });
  const basicJsPlan = await prisma.membershipPlan.findUnique({
    where: { code: "job-seeker-basic" },
  });
  assert(starterEmpPlan && basicJsPlan, "Required membership plans missing in isolated DB");

  const adminUser = await prisma.user.create({
    data: {
      fullName: "Phase3 Admin",
      email: `p3_admin_${tag}@test.local`,
      passwordHash: pwHash,
      role: "ADMIN",
      status: "ACTIVE",
      isVerified: true,
      emailVerified: true,
      adminProfile: { create: { designation: "Admin" } },
    },
  });

  const makeEmployer = async (
    suffix: string,
    verificationStatus: "PENDING" | "UNDER_REVIEW" | "REJECTED" | "VERIFIED"
  ) =>
    prisma.user.create({
      data: {
        fullName: `Emp ${suffix}`,
        email: `p3_emp_${suffix}_${tag}@test.local`,
        passwordHash: pwHash,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        employerProfile: {
          create: {
            organizationName: `Hospital ${suffix} ${tag}`,
            organizationType: "Hospital",
            city: "Kochi",
            state: "Kerala",
            country: "India",
            verificationStatus,
          },
        },
      },
      include: { employerProfile: true },
    });

  const empPending = await makeEmployer("pending", "PENDING");
  const empReview = await makeEmployer("review", "UNDER_REVIEW");
  const empRejected = await makeEmployer("rejected", "REJECTED");
  const empVerifiedNoSub = await makeEmployer("nosub", "VERIFIED");
  const empVerifiedSub = await makeEmployer("verified", "VERIFIED");
  const empForRevoke = await makeEmployer("revoke", "VERIFIED");

  // Subscribe empVerifiedSub, empPending (even WITH a plan, verification blocks!), empForRevoke, and a Job Seeker
  await billingService.testCheckout(empPending.id, { planId: starterEmpPlan.id });
  await billingService.testCheckout(empVerifiedSub.id, { planId: starterEmpPlan.id });
  await billingService.testCheckout(empForRevoke.id, { planId: starterEmpPlan.id });

  const jsApplicant = await prisma.user.create({
    data: {
      fullName: "Phase3 Nurse",
      email: `p3_js_${tag}@test.local`,
      passwordHash: pwHash,
      role: "JOB_SEEKER",
      status: "ACTIVE",
      isVerified: true,
      emailVerified: true,
      jobSeekerProfile: {
        create: {
          designation: "ICU Nurse",
          specialty: "Critical Care",
          verificationStatus: "VERIFIED",
        },
      },
    },
    include: { jobSeekerProfile: true },
  });
  await billingService.testCheckout(jsApplicant.id, { planId: basicJsPlan.id });
  const storedCv = await savePrivateFile({
    folder: "resumes",
    ownerId: jsApplicant.jobSeekerProfile!.id,
    originalName: "p3-cv.pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"),
    extension: "pdf",
  });
  const jsApplicantResume = await prisma.resume.create({
    data: {
      jobSeekerId: jsApplicant.jobSeekerProfile!.id,
      name: "P3 CV",
      fileName: storedCv.safeFileName,
      storagePath: storedCv.storagePath,
      mimeType: "application/pdf",
      fileSize: 40,
      isDefault: true,
    },
  });

  // 1-4. PENDING / UNDER_REVIEW / REJECTED employers can save DRAFTs but CANNOT submit/publish
  for (const [label, emp] of [
    ["PENDING", empPending],
    ["UNDER_REVIEW", empReview],
    ["REJECTED", empRejected],
  ] as const) {
    const draft = await jobService.createJob(
      emp.id,
      baseJobInput(`Unverified Draft ${label} ${tag}`)
    );
    assert(draft.status === "DRAFT", `${label} draft creation failed`);
    await expectErrorStatus(
      () => jobService.submitJob(emp.id, draft.id),
      403,
      `${label} submitJob blocked`
    );
    await expectErrorStatus(
      () => jobService.publishJob(emp.id, draft.id),
      403,
      `${label} publishJob bypass blocked`
    );
    const ent = await entitlementService.getEffectiveEntitlements(emp.id);
    assert(ent.jobPostsReserved === 0 && ent.jobPostsUsed === 0, `${label} must use 0 quota`);
  }
  passed.push("1-4. PENDING, UNDER_REVIEW, and REJECTED employers can save DRAFTs but cannot submit/publish (0 quota)");

  // 5. VERIFIED employer without active paid subscription cannot submit
  const noSubDraft = await jobService.createJob(
    empVerifiedNoSub.id,
    baseJobInput(`Verified NoSub Draft ${tag}`)
  );
  assert(noSubDraft.status === "DRAFT", "NoSub draft creation failed");
  await expectErrorStatus(
    () => jobService.submitJob(empVerifiedNoSub.id, noSubDraft.id),
    403,
    "Verified without subscription submit blocked"
  );
  passed.push("5. VERIFIED employer without active subscription can save drafts but cannot submit");

  // 6 & 8. Verified employer with Starter (3 posts) creates draft; direct status/isFeatured injection fails strict Zod
  let strictPayloadBlocked = false;
  try {
    jobValidator.validateCreate({
      ...baseJobInput(`Hack Status ${tag}`),
      status: "PUBLISHED",
    });
  } catch {
    strictPayloadBlocked = true;
  }
  assert(strictPayloadBlocked, "Strict Zod validator must reject status field in create payload");

  const job1 = await jobService.createJob(
    empVerifiedSub.id,
    baseJobInput(`Primary ICU Nurse ${tag}`)
  );
  assert(job1.status === "DRAFT", "job1 must start as DRAFT");

  const submitted1 = await jobService.submitJob(empVerifiedSub.id, job1.id);
  assert(submitted1.status === "PENDING_APPROVAL", "submitJob must transition DRAFT -> PENDING_APPROVAL");
  assert(submitted1.submittedAt !== null, "submittedAt must be set");
  assert(submitted1.approvalType === "INITIAL", "approvalType must be INITIAL");

  let ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(
    ent.jobPostsReserved === 1 && ent.jobPostsUsed === 0 && ent.jobPostsRemaining === 2,
    `Expected reserved=1, used=0, remaining=2, got ${JSON.stringify(ent)}`
  );

  const adminNotifs = await prisma.notification.count({
    where: {
      userId: adminUser.id,
      entityId: job1.id,
      type: "JOB_MODERATION",
    },
  });
  assert(adminNotifs === 1, "Admin notification must be created on job submission");
  passed.push("6 & 8. Submit transitions DRAFT -> PENDING_APPROVAL, reserves 1 quota, notifies Admins; strict create blocks status injection");

  // 7 & 9. Legacy publishJob routes to PENDING_APPROVAL (never PUBLISHED) & duplicate submit fails
  const job2 = await jobService.createJob(
    empVerifiedSub.id,
    baseJobInput(`Legacy Route ICU Nurse ${tag}`)
  );
  const viaPublish = await jobService.publishJob(empVerifiedSub.id, job2.id);
  assert(viaPublish.status === "PENDING_APPROVAL", "publishJob alias MUST route to PENDING_APPROVAL, not PUBLISHED");

  await expectErrorStatus(
    () => jobService.submitJob(empVerifiedSub.id, job2.id),
    [400, 409],
    "Duplicate submit while PENDING_APPROVAL must fail"
  );
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(ent.jobPostsReserved === 2 && ent.jobPostsRemaining === 1, "Reserved count should be 2");
  passed.push("7 & 9. Legacy publish alias routes safely to PENDING_APPROVAL; duplicate submission rejected without double reservation");

  // 11 & 12. DRAFT / PENDING_APPROVAL hidden from public & saved jobs & applications; PENDING_APPROVAL not editable directly
  const pubSearch1 = await jobSeekerJobService.getJobs({ search: `${tag}`, page: 1, limit: 20 });
  assert(pubSearch1.jobs.length === 0, "Unapproved jobs must not appear in Job Seeker search");
  await expectErrorStatus(
    () => jobSeekerJobService.getJobById(job1.id),
    404,
    "PENDING_APPROVAL job must 404 publicly"
  );
  await expectErrorStatus(
    () => savedJobService.saveJob(jsApplicant.id, job1.id),
    404,
    "PENDING_APPROVAL job cannot be saved"
  );
  await expectErrorStatus(
    () => applicationService.applyForJob(jsApplicant.id, { jobId: job1.id }),
    400,
    "Cannot apply to PENDING_APPROVAL job"
  );
  const publicHome = await contentService.getPublicHomeData();
  assert(
    !publicHome.featuredJobs.some((j) => j.id === job1.id || j.id === job2.id),
    "Unapproved jobs must not appear on public home"
  );
  await expectErrorStatus(
    () => jobService.updateJob(empVerifiedSub.id, job1.id, { vacancies: 5 }),
    [400, 409],
    "PENDING_APPROVAL job cannot be edited directly"
  );
  passed.push("11 & 12. Unapproved jobs excluded from public search/home/save/apply; PENDING_APPROVAL cannot be edited directly");

  // 13. Withdraw submission returns to DRAFT and releases reservation
  const withdrawn = await jobService.withdrawSubmission(empVerifiedSub.id, job2.id);
  assert(withdrawn.status === "DRAFT", "Withdrawn initial job must return to DRAFT");
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(ent.jobPostsReserved === 1 && ent.jobPostsRemaining === 2, "Withdraw must release reservation");
  passed.push("13. Withdraw submission returns job to DRAFT and releases reserved quota");

  // 10. Concurrency guard: 2 remaining quota -> submit job2 (leaves 1), then race 2 concurrent submissions (jobA & jobB)
  await jobService.submitJob(empVerifiedSub.id, job2.id); // now 2 reserved, 1 remaining
  const jobRaceA = await jobService.createJob(empVerifiedSub.id, baseJobInput(`Race A ${tag}`));
  const jobRaceB = await jobService.createJob(empVerifiedSub.id, baseJobInput(`Race B ${tag}`));
  const raceSub = await Promise.allSettled([
    jobService.submitJob(empVerifiedSub.id, jobRaceA.id),
    jobService.submitJob(empVerifiedSub.id, jobRaceB.id),
  ]);
  const subOk = raceSub.filter((r) => r.status === "fulfilled").length;
  const subFail = raceSub.filter((r) => r.status === "rejected").length;
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(subOk === 1 && subFail === 1 && ent.jobPostsReserved === 3 && ent.jobPostsRemaining === 0,
    `Concurrent submit race failed: ok=${subOk}, fail=${subFail}, reserved=${ent.jobPostsReserved}`);
  passed.push("10. Concurrent submission race enforces limit atomically (1 succeeded, 1 rejected)");

  // Release one slot cleanly by rejecting jobRaceA or jobRaceB (whichever is PENDING_APPROVAL)
  const wonRaceId = (await prisma.job.findFirst({
    where: { id: { in: [jobRaceA.id, jobRaceB.id] }, status: "PENDING_APPROVAL" },
  }))!.id;

  // 14 & 15. Admin moderateJob direct PUBLISHED blocked (Zod rejects), unverified employer approval blocked
  let moderatePublishBlocked = false;
  try {
    await adminService.moderateJob(adminUser.id, job1.id, {
      status: "PUBLISHED",
      reason: "Attempt bypass",
    });
  } catch {
    moderatePublishBlocked = true;
  }
  assert(moderatePublishBlocked, "adminService.moderateJob must reject direct status=PUBLISHED");

  await expectErrorStatus(
    () => adminService.moderateJob(adminUser.id, job1.id, { isFeatured: true, reason: "Feature pending" }),
    400,
    "moderateJob cannot feature non-PUBLISHED job"
  );

  await prisma.employerProfile.update({
    where: { id: empVerifiedSub.employerProfile!.id },
    data: { verificationStatus: "UNDER_REVIEW" },
  });
  await expectErrorStatus(
    () => adminService.approveJob(adminUser.id, job1.id, {}),
    403,
    "Admin approveJob must fail if employer verification revoked to UNDER_REVIEW"
  );
  await prisma.employerProfile.update({
    where: { id: empVerifiedSub.employerProfile!.id },
    data: { verificationStatus: "VERIFIED" },
  });
  passed.push("14 & 15. Admin moderateJob bypasses & non-VERIFIED employer approvals blocked");

  // 16 & 17. Concurrent Admin approval of SAME job1 -> only 1 succeeds, finalizes quota once, notifies employer
  const approveRace = await Promise.allSettled([
    adminService.approveJob(adminUser.id, job1.id, { reason: "Verified clinical role" }),
    adminService.approveJob(adminUser.id, job1.id, { reason: "Duplicate click" }),
  ]);
  assert(
    approveRace.filter((r) => r.status === "fulfilled").length === 1 &&
      approveRace.filter((r) => r.status === "rejected").length === 1,
    "Concurrent Admin approval of same job must succeed once and reject duplicate"
  );
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(ent.jobPostsUsed === 1 && ent.jobPostsReserved === 2, "Approve should convert 1 reserved -> 1 used");

  const empApprovedNotif = await prisma.notification.count({
    where: {
      userId: empVerifiedSub.id,
      entityId: job1.id,
      type: "JOB_MODERATION",
      title: "Job Approved & Published",
    },
  });
  assert(empApprovedNotif === 1, "Employer should receive JOB_APPROVED notification");
  passed.push("16 & 17. Concurrent Admin approval guarded atomically; quota finalized & employer notified");

  // 18. Approved PUBLISHED job visible publicly & accepts Job Seeker application
  const pubFound = await jobSeekerJobService.getJobById(job1.id);
  assert(pubFound.status === "PUBLISHED", "Approved job must be publicly readable");
  const applied = await applicationService.applyForJob(jsApplicant.id, {
    jobId: job1.id,
    resumeId: jsApplicantResume.id,
    coverLetter: "Interested in critical care ICU shift role.",
  });
  assert(applied.status === "SUBMITTED", "Eligible Job Seeker must be able to apply to approved job");
  passed.push("18. Approved PUBLISHED job appears publicly and accepts applications");

  // 19 & 20. Reject with short reason fails; Reject with valid reason releases quota, stores reason; Resubmit succeeds with attempt 2
  await expectErrorStatus(
    () => adminService.rejectJob(adminUser.id, job2.id, { reason: "No" }),
    [400],
    "Reject without meaningful reason must fail"
  );
  const rejected2 = await adminService.rejectJob(adminUser.id, job2.id, {
    reason: "Clarify ICU shift allowance and night duty roster details.",
  });
  assert(rejected2.status === "REJECTED", "rejectJob must set status REJECTED");
  assert(
    rejected2.rejectionReason?.includes("ICU shift allowance"),
    "Rejection reason must be persisted"
  );
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(ent.jobPostsUsed === 1 && ent.jobPostsReserved === 1 && ent.jobPostsRemaining === 1,
    `Expected used=1, reserved=1, remaining=1 after reject, got ${JSON.stringify(ent)}`);

  await expectErrorStatus(
    () => jobSeekerJobService.getJobById(job2.id),
    404,
    "Rejected job must remain hidden publicly"
  );

  // Edit rejected job (stays REJECTED) then resubmit
  const editedRejected = await jobService.updateJob(empVerifiedSub.id, job2.id, {
    description: "Updated ICU nurse shift schedule with clear day/night allowance terms.",
  });
  assert(editedRejected.status === "REJECTED", "Editing rejected job preserves REJECTED until resubmitted");
  const resubmitted2 = await jobService.submitJob(empVerifiedSub.id, job2.id);
  assert(resubmitted2.status === "PENDING_APPROVAL", "Resubmitted rejected job must be PENDING_APPROVAL");
  const resRecords = await prisma.jobQuotaReservation.findMany({
    where: { jobId: job2.id },
    orderBy: { attemptNumber: "asc" },
  });
  assert(
    resRecords.length === 3 &&
      resRecords[0].status === "RELEASED" &&
      resRecords[1].status === "RELEASED" &&
      resRecords[2].status === "RESERVED" &&
      resRecords[2].attemptNumber === 3,
    `Resubmission must preserve prior RELEASED attempts and create RESERVED attempt 3 (got ${JSON.stringify(resRecords.map((r) => ({ attempt: r.attemptNumber, status: r.status })))})`
  );
  passed.push("19 & 20. Admin rejection validation, quota release, employer edit, and resubmission (attempt 2) verified");

  // 21, 22, 23. Material vs Non-material edit on PUBLISHED job + reject material edit & resubmit with 0 extra quota
  const nonMaterial = await jobService.updateJob(empVerifiedSub.id, job1.id, {
    vacancies: 4,
    isUrgent: true,
  });
  assert(nonMaterial.status === "PUBLISHED", "Non-material edit (vacancies/urgent) must stay PUBLISHED");

  const materialEdit = await jobService.updateJob(empVerifiedSub.id, job1.id, {
    title: `Lead ICU Nurse Updated ${tag}`,
  });
  assert(
    materialEdit.status === "PENDING_APPROVAL" && materialEdit.approvalType === "MATERIAL_EDIT",
    "Material title change must transition PUBLISHED -> PENDING_APPROVAL (MATERIAL_EDIT)"
  );
  const entAfterMatEdit = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(
    entAfterMatEdit.jobPostsUsed === ent.jobPostsUsed &&
      entAfterMatEdit.jobPostsReserved === 2,
    "Material edit must NOT consume or reserve extra job quota"
  );
  await expectErrorStatus(
    () => jobSeekerJobService.getJobById(job1.id),
    404,
    "Job awaiting MATERIAL_EDIT approval must be hidden from public search"
  );

  // Reject material edit, then edit and resubmit
  const matRejected = await adminService.rejectJob(adminUser.id, job1.id, {
    reason: "Provide clinical experience alignment for Lead title.",
  });
  assert(matRejected.status === "REJECTED" && matRejected.approvalType === "MATERIAL_EDIT",
    "Material edit rejection must retain MATERIAL_EDIT approvalType");

  const matResubmitted = await jobService.submitJob(empVerifiedSub.id, job1.id);
  assert(matResubmitted.status === "PENDING_APPROVAL", "Resubmitting rejected MATERIAL_EDIT must succeed with 0 extra quota");
  const matReapproved = await adminService.approveJob(adminUser.id, job1.id, { reason: "Aligned" });
  assert(matReapproved.status === "PUBLISHED", "Admin re-approval restores PUBLISHED");
  const entAfterMatApprove = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(entAfterMatApprove.jobPostsUsed === 1, "MATERIAL_EDIT approval must keep jobPostsUsed=1");
  passed.push("21-23. Non-material stays PUBLISHED; MATERIAL_EDIT triggers re-approval, hides publicly, rejects/resubmits/approves at 0 extra quota");

  // 24. Pause, Reopen, Close (no reopen after close, no quota restore), Archive pending releases reservation
  const paused = await jobService.pauseJob(empVerifiedSub.id, job1.id);
  assert(paused.status === "PAUSED", "Pause failed");
  const reopened = await jobService.reopenJob(empVerifiedSub.id, job1.id);
  assert(reopened.status === "PUBLISHED", "Reopen failed");
  const closed = await jobService.closeJob(empVerifiedSub.id, job1.id);
  assert(closed.status === "CLOSED", "Close failed");
  await expectErrorStatus(
    () => jobService.reopenJob(empVerifiedSub.id, job1.id),
    [400, 409],
    "CLOSED job must not reopen"
  );
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(ent.jobPostsUsed === 1, "Closing job must not restore consumed quota");

  const archivedPending = await jobService.archiveJob(empVerifiedSub.id, job2.id);
  assert(archivedPending.status === "ARCHIVED", "Archive pending job failed");
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(ent.jobPostsReserved === 1, "Archiving PENDING_APPROVAL job must release its reservation");
  passed.push("24. Pause/Reopen/Close/Archive lifecycle & quota rules verified");

  // 25. Admin moderateJob(CLOSED) on PENDING_APPROVAL + expireOutdatedJobs releases pending reservation
  await adminService.moderateJob(adminUser.id, wonRaceId, {
    status: "CLOSED",
    reason: "Closed by moderation queue test",
  });
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(ent.jobPostsReserved === 0, "Admin closing PENDING_APPROVAL must release reserved quota");

  const expJob = await jobService.createJob(
    empVerifiedSub.id,
    baseJobInput(`Expiring Pending ${tag}`, {
      applicationDeadline: new Date(Date.now() + 60000).toISOString(),
    })
  );
  await jobService.submitJob(empVerifiedSub.id, expJob.id);
  await prisma.job.update({
    where: { id: expJob.id },
    data: { applicationDeadline: new Date(Date.now() - 5000) },
  });
  await jobRepository.expireOutdatedJobs();
  const expReloaded = await prisma.job.findUnique({ where: { id: expJob.id } });
  ent = await entitlementService.getEffectiveEntitlements(empVerifiedSub.id);
  assert(
    expReloaded?.status === "EXPIRED" && ent.jobPostsReserved === 0,
    "expireOutdatedJobs must expire past-deadline PENDING_APPROVAL job and release reservation"
  );
  passed.push("25. Admin moderate-close & deadline expiry on PENDING_APPROVAL both release reserved quota");

  // 26. Expired natural subscription allows approval of existing valid reservation; REVOKED blocks approval
  const naturalEndJob = await jobService.createJob(
    empForRevoke.id,
    baseJobInput(`Natural Expiry Approval ${tag}`)
  );
  await jobService.submitJob(empForRevoke.id, naturalEndJob.id);
  const revokeBlockedJob = await jobService.createJob(
    empForRevoke.id,
    baseJobInput(`Revoked Sub Approval ${tag}`)
  );
  await jobService.submitJob(empForRevoke.id, revokeBlockedJob.id);

  await prisma.subscription.updateMany({
    where: { userId: empForRevoke.id },
    data: { endsAt: new Date(Date.now() - 60000) },
  });
  const approvedAfterNaturalEnd = await adminService.approveJob(adminUser.id, naturalEndJob.id, {});
  assert(
    approvedAfterNaturalEnd.status === "PUBLISHED",
    "Pending job with valid reservation should be approvable after natural endsAt expiry"
  );

  await prisma.subscription.updateMany({
    where: { userId: empForRevoke.id },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  await expectErrorStatus(
    () => adminService.approveJob(adminUser.id, revokeBlockedJob.id, {}),
    403,
    "Admin approval must be blocked if subscription was REVOKED"
  );
  passed.push("26. Post-expiry pending approval allowed for natural end, strictly blocked for REVOKED subscription");

  // 27. deleteDraft guards + Moderation logs check
  await expectErrorStatus(
    () => jobService.deleteJob(empVerifiedSub.id, expJob.id),
    [400, 409],
    "Non-DRAFT job cannot be deleted"
  );
  const pureDraft = await jobService.createJob(empVerifiedSub.id, baseJobInput(`Delete Me ${tag}`));
  await jobService.deleteJob(empVerifiedSub.id, pureDraft.id);
  assert(
    (await prisma.job.findUnique({ where: { id: pureDraft.id } })) === null,
    "Pure draft deletion failed"
  );
  const modLogs = await jobService.getModerationLogs(empVerifiedSub.id, job1.id);
  const jobAuditLogs = await prisma.auditLog.findMany({
    where: { entityId: job1.id, entityType: "Job" },
  });
  assert(
    modLogs.length === 3 &&
      modLogs.some((l) => l.action === "APPROVED") &&
      modLogs.some((l) => l.action === "MATERIAL_EDIT_REJECTED") &&
      modLogs.some((l) => l.action === "MATERIAL_EDIT_APPROVED") &&
      jobAuditLogs.some((a) => a.action === "JOB_SUBMITTED") &&
      jobAuditLogs.some((a) => a.action === "JOB_RESUBMITTED"),
    `Expected 3 JobModerationLog entries + submit/resubmit AuditLog entries (got modLogs=${modLogs.length}, audit=${jobAuditLogs.length})`
  );
  passed.push("27. Draft-only delete & JobModerationLog history verified");

  // 28. Invalid reservation counter tampering -> atomic rollback test (zero partial update)
  const tamperJob = await jobService.createJob(empVerifiedSub.id, baseJobInput(`Rollback Guard ${tag}`));
  await jobService.submitJob(empVerifiedSub.id, tamperJob.id);
  await prisma.subscription.updateMany({
    where: { userId: empVerifiedSub.id },
    data: { jobPostsReserved: 0 }, // simulate counter mismatch
  });
  let rollbackTriggered = false;
  try {
    await adminService.approveJob(adminUser.id, tamperJob.id, {});
  } catch (err: unknown) {
    rollbackTriggered = (err as { statusCode?: number }).statusCode === 409;
  }
  const tamperAfter = await prisma.job.findUnique({ where: { id: tamperJob.id } });
  assert(
    rollbackTriggered && tamperAfter?.status === "PENDING_APPROVAL",
    "Approve transaction must roll back job status when reservation counter integrity check fails"
  );
  // Restore clean reserved=1 and reject cleanly
  await prisma.subscription.updateMany({
    where: { userId: empVerifiedSub.id },
    data: { jobPostsReserved: 1 },
  });
  await adminService.rejectJob(adminUser.id, tamperJob.id, { reason: "Cleanup after rollback guard verification" });
  passed.push("28. Transaction rollback & reservation counter mismatch integrity guard verified");

  console.log("ISOLATED_PHASE3_TESTS_PASSED:");
  for (const line of passed) console.log(" -", line);
}

run()
  .catch((err) => {
    console.error("ISOLATED_PHASE3_TEST_FAILURE:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(process.exitCode || 0);
  });


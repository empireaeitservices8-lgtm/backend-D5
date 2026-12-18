if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: qa-23-bugs.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import { randomUUID } from "node:crypto";
import { prisma } from "../src/config/database";
import { env } from "../src/config/env";
import { registerSchema } from "../src/validators/auth.validator";
import { updateProfileSchema } from "../src/validators/profile.validator";
import { updateEmployerProfileSchema } from "../src/validators/employerProfile.validator";
import { authService } from "../src/services/auth.service";
import { billingService } from "../src/services/billing.service";
import { applicationService } from "../src/services/application.service";
import { employerApplicationService } from "../src/services/employerApplication.service";
import { resumeService } from "../src/services/resume.service";
import { messageService } from "../src/services/message.service";
import { adminService } from "../src/services/admin.service";
import { entitlementService } from "../src/services/entitlement.service";
import { deletePrivateFile, savePrivateFile } from "../src/utils/storage";
import { recordAuditLog } from "../src/services/audit.service";
import { hashPassword } from "../src/utils/password";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`QA TEST FAILED: ${msg}`);
}

async function expectError(
  fn: () => Promise<unknown> | unknown,
  allowedStatuses: number[],
  label: string
) {
  try {
    await fn();
  } catch (err: unknown) {
    const code =
      (err as { statusCode?: number }).statusCode ??
      ((err as { name?: string }).name === "ZodError" ? 400 : undefined);
    if (code && allowedStatuses.includes(code)) return err;
    throw new Error(
      `${label}: expected ${allowedStatuses.join("/")}, got ${code ?? "none"} (${err instanceof Error ? err.message : String(err)})`
    );
  }
  throw new Error(`${label}: expected error but succeeded`);
}

async function run() {
  const passed: string[] = [];
  const tag = Date.now();
  const pwPlain = `QaTest@${tag}!Pass`;
  const pwHash = await hashPassword(pwPlain);

  // ------------------------------------------------------------------
  // 1. JS-001 & EMP-001: Personal name validation vs org name preservation
  // ------------------------------------------------------------------
  for (const validName of ["Anjali Thomas", "Mary Ann", "Anne-Marie", "O'Connor", "José Álvarez"]) {
    const parsed = registerSchema.safeParse({
      fullName: `  ${validName}  `,
      email: `valid_${tag}@test.local`,
      phone: "9876543210",
      password: pwPlain,
      role: "JOB_SEEKER",
      designation: "Registered Nurse",
      acceptTerms: true,
    });
    assert(parsed.success, `Valid name rejected: ${validName}`);
  }
  for (const badName of ["12345", "Anjali123", "@#$%", "A", "99 Names"]) {
    assert(
      !registerSchema.safeParse({
        fullName: badName,
        email: `bad_${tag}@test.local`,
        password: pwPlain,
        role: "JOB_SEEKER",
        acceptTerms: true,
      }).success,
      `Invalid register fullName accepted: ${badName}`
    );
    assert(
      !updateProfileSchema.safeParse({ fullName: badName }).success,
      `Invalid JS profile fullName accepted: ${badName}`
    );
    assert(
      !updateEmployerProfileSchema.safeParse({ fullName: badName }).success,
      `Invalid employer fullName accepted: ${badName}`
    );
  }
  assert(
    updateEmployerProfileSchema.safeParse({
      organizationName: "Apollo 24/7 Care & Diagnostic Ltd.",
      fullName: "O'Connor",
    }).success,
    "Employer organization name with numbers/punctuation must stay valid"
  );
  passed.push("JS-001 & EMP-001: Personal name validation & organization name preservation verified");

  // ------------------------------------------------------------------
  // 2. JS-002, EMP-002 & EMP-003: Indian mobile & international phone validation
  // ------------------------------------------------------------------
  for (const okPhone of ["9876543210", "6789012345", "+91 98765 43210", "+14155552671", ""]) {
    assert(
      registerSchema.safeParse({
        fullName: "Anjali Thomas",
        email: `p_${tag}@test.local`,
        phone: okPhone,
        password: pwPlain,
        role: "EMPLOYER",
        organizationName: "Care 24 Hospital",
        organizationType: "Hospital",
        acceptTerms: true,
      }).success,
      `Valid phone rejected: ${okPhone}`
    );
    assert(
      updateEmployerProfileSchema.safeParse({
        phone: okPhone || null,
        contactPhone: okPhone || null,
      }).success,
      `Valid employer profile phone rejected: ${okPhone}`
    );
  }
  for (const badPhone of ["41234", "1234567890", "5987654321", "98765432101", "9876543210123", "+91 41234", "+91 98765432101", "98765abc10"]) {
    assert(
      !registerSchema.safeParse({
        fullName: "Anjali Thomas",
        email: `bp_${tag}@test.local`,
        phone: badPhone,
        password: pwPlain,
        role: "JOB_SEEKER",
        acceptTerms: true,
      }).success,
      `Invalid register phone accepted: ${badPhone}`
    );
    assert(
      !updateProfileSchema.safeParse({ phone: badPhone }).success,
      `Invalid JS profile phone accepted: ${badPhone}`
    );
    assert(
      !updateEmployerProfileSchema.safeParse({ contactPhone: badPhone }).success,
      `Invalid employer contactPhone accepted: ${badPhone}`
    );
  }
  passed.push("JS-002, EMP-002, EMP-003: Domestic 10-digit [6-9], 5-digit starting 4 rejection, and international E.164 verified");

  // ------------------------------------------------------------------
  // 3. JS-003: Healthcare designations vs numeric/symbol-only
  // ------------------------------------------------------------------
  for (const okDes of ["Registered Nurse", "Medical Officer", "Nurse Grade II", "Consultant – Cardiology", "Lab Technician"]) {
    assert(
      updateProfileSchema.safeParse({ designation: okDes }).success &&
        updateEmployerProfileSchema.safeParse({ designation: okDes }).success,
      `Valid designation rejected: ${okDes}`
    );
  }
  for (const badDes of ["12345", "@#$%", "123-456", "!"]) {
    assert(
      !updateProfileSchema.safeParse({ designation: badDes }).success &&
        !updateEmployerProfileSchema.safeParse({ designation: badDes }).success,
      `Invalid designation accepted: ${badDes}`
    );
  }
  assert(
    !updateProfileSchema.safeParse({
      workExperience: [
        {
          organization: "City Hospital",
          designation: "   ",
          startDate: "2022-01-01",
          currentlyWorking: true,
        },
      ],
    }).success,
    "Mandatory workExperience designation must reject whitespace-only"
  );
  passed.push("JS-003: Designation validation verified");

  // ------------------------------------------------------------------
  // Setup isolated test actors (Admin, 2 Verified Employers, 2 Job Seekers)
  // ------------------------------------------------------------------
  const adminUser = await prisma.user.create({
    data: {
      fullName: "QA Admin",
      email: `qa_admin_${tag}@test.local`,
      passwordHash: pwHash,
      role: "ADMIN",
      status: "ACTIVE",
      isVerified: true,
      emailVerified: true,
      adminProfile: { create: { designation: "Lead Admin" } },
    },
  });

  const bizPlan = await prisma.membershipPlan.findUniqueOrThrow({
    where: { code: "employer-business" },
  });
  const basicJsPlan = await prisma.membershipPlan.findUniqueOrThrow({
    where: { code: "job-seeker-basic" },
  });

  const makeEmployer = async (name: string) => {
    const u = await prisma.user.create({
      data: {
        fullName: name,
        email: `qa_emp_${randomUUID().slice(0, 8)}_${tag}@test.local`,
        passwordHash: pwHash,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        employerProfile: {
          create: {
            organizationName: `${name} Hospital ${tag}`,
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
    await billingService.testCheckout(u.id, { planId: bizPlan.id, mode: "NEW" });
    return u;
  };

  const makeSeeker = async (name: string) => {
    const u = await prisma.user.create({
      data: {
        fullName: name,
        email: `qa_js_${randomUUID().slice(0, 8)}_${tag}@test.local`,
        passwordHash: pwHash,
        role: "JOB_SEEKER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        jobSeekerProfile: {
          create: {
            designation: "Registered Nurse",
            specialty: "Critical Care",
            city: "Kochi",
            state: "Kerala",
            country: "India",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { jobSeekerProfile: true },
    });
    await billingService.testCheckout(u.id, { planId: basicJsPlan.id, mode: "NEW" });
    return u;
  };

  const emp1 = await makeEmployer("QA Hospital One");
  const emp2 = await makeEmployer("QA Hospital Two");
  const js1 = await makeSeeker("Anjali Thomas");
  const js2 = await makeSeeker("Mary Ann");

  // ------------------------------------------------------------------
  // 4. ADM-004: Event past dates rejected; historical event management preserved
  // ------------------------------------------------------------------
  await expectError(
    () =>
      adminService.createEvent(adminUser.id, {
        title: `Past Event ${tag}`,
        description: "Historical event test validation check",
        organizer: "D5 Connect",
        category: "WEBINAR",
        mode: "ONLINE",
        status: "PUBLISHED",
        startDate: new Date(Date.now() - 3600_000).toISOString(),
        location: "Online",
        duration: "1 Hour",
      }),
    [400],
    "ADM-004 past startDate"
  );
  const futureStart = new Date(Date.now() + 72 * 3600_000);
  await expectError(
    () =>
      adminService.createEvent(adminUser.id, {
        title: `Inverted End Event ${tag}`,
        description: "End before start must fail validation",
        organizer: "D5 Connect",
        category: "WEBINAR",
        mode: "ONLINE",
        status: "PUBLISHED",
        startDate: futureStart.toISOString(),
        endDate: new Date(futureStart.getTime() - 600_000).toISOString(),
        location: "Online",
        duration: "1 Hour",
      }),
    [400],
    "ADM-004 endDate <= startDate"
  );
  const okEvent = await adminService.createEvent(adminUser.id, {
    title: `Future Clinical CME ${tag}`,
    description: "Valid upcoming conference with future dates",
    organizer: "D5 Connect",
    category: "CONFERENCE",
    mode: "ONLINE",
    status: "PUBLISHED",
    startDate: futureStart.toISOString(),
    endDate: new Date(futureStart.getTime() + 7200_000).toISOString(),
    location: "Online",
    duration: "2 Hours",
  });
  // Historical past event status management remains allowed
  const pastHist = await prisma.event.create({
    data: {
      title: `Completed Event ${tag}`,
      description: "Historical completed event record",
      organizer: "D5 Connect",
      category: "WORKSHOP",
      mode: "ONLINE",
      status: "PUBLISHED",
      startDate: new Date(Date.now() - 86400_000),
      location: "Online",
      duration: "2 Hours",
    },
  });
  const managedHist = await adminService.updateEvent(adminUser.id, pastHist.id, {
    status: "CANCELLED",
  });
  assert(okEvent.id && managedHist.status === "CANCELLED", "Event create/history management failed");
  passed.push("ADM-004: Past event start blocked, endDate > startDate enforced, historical management preserved");

  // ------------------------------------------------------------------
  // 5. ADM-003: Audit log search & sensitive metadata redaction
  // ------------------------------------------------------------------
  await recordAuditLog(prisma, {
    actorUserId: adminUser.id,
    action: "QA_AUDIT_REDACT_CHECK",
    entityType: "User",
    entityId: js1.id,
    metadata: {
      reason: `AuditCheck-${tag}`,
      password: "MustNeverAppear",
      sessionToken: "MustNeverAppear",
      nested: { apiKey: "Secret123", safeNote: "Visible" },
    },
  });
  const auditRes = await adminService.listAuditLogs({
    search: "QA_AUDIT_REDACT_CHECK",
    entityType: "User",
  });
  const redactedItem = auditRes.items.find((i) => i.action === "QA_AUDIT_REDACT_CHECK");
  assert(redactedItem, "Audit log search should locate record");
  const meta = redactedItem.metadata as Record<string, unknown>;
  assert(
    meta.password === "[REDACTED]" &&
      meta.sessionToken === "[REDACTED]" &&
      (meta.nested as Record<string, unknown>).apiKey === "[REDACTED]" &&
      (meta.nested as Record<string, unknown>).safeNote === "Visible",
    `Audit log metadata redaction failed: ${JSON.stringify(meta)}`
  );
  passed.push("ADM-003: Audit log search and sensitive field redaction verified");

  // ------------------------------------------------------------------
  // 6. JS-006 & EMP-009: Mandatory resume validation, ownership, quota protection & file access
  // ------------------------------------------------------------------
  const liveJob = await prisma.job.create({
    data: {
      employerId: emp1.employerProfile!.id,
      title: `QA ICU Nurse ${tag}`,
      specialty: "Critical Care",
      description: "Live approved job for resume and messaging verification.",
      jobType: "FULL_TIME",
      workMode: "ON_SITE",
      country: "India",
      state: "Kerala",
      city: "Kochi",
      vacancies: 3,
      status: "PUBLISHED",
      publishedAt: new Date(),
      applicationDeadline: new Date(Date.now() + 10 * 86400_000),
    },
  });

  // Upload valid PDF resume for js1 and js2
  const validPdfBuffer = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
  const js1Resume = await resumeService.uploadResume(
    js1.id,
    { name: "Anjali ICU CV" },
    {
      originalname: "anjali-cv.pdf",
      buffer: validPdfBuffer,
      size: validPdfBuffer.length,
      mimetype: "application/pdf",
    } as Express.Multer.File
  );
  const js2Resume = await resumeService.uploadResume(
    js2.id,
    { name: "Mary CV" },
    {
      originalname: "mary-cv.pdf",
      buffer: validPdfBuffer,
      size: validPdfBuffer.length,
      mimetype: "application/pdf",
    } as Express.Multer.File
  );

  // Missing resumeId rejected, consumes 0 quota
  await expectError(
    () => applicationService.applyForJob(js1.id, { jobId: liveJob.id }),
    [400],
    "JS-006 missing resumeId"
  );
  // Another Job Seeker's resumeId rejected, consumes 0 quota
  await expectError(
    () => applicationService.applyForJob(js1.id, { jobId: liveJob.id, resumeId: js2Resume.id }),
    [400],
    "JS-006 cross-user resumeId"
  );
  // Resume record whose file is missing from disk rejected, consumes 0 quota
  const orphanStored = await savePrivateFile({
    folder: "resumes",
    ownerId: js1.jobSeekerProfile!.id,
    originalName: "missing.pdf",
    buffer: validPdfBuffer,
    extension: "pdf",
  });
  const orphanResume = await prisma.resume.create({
    data: {
      jobSeekerId: js1.jobSeekerProfile!.id,
      name: "Missing Disk File CV",
      fileName: orphanStored.safeFileName,
      storagePath: orphanStored.storagePath,
      mimeType: "application/pdf",
      fileSize: validPdfBuffer.length,
    },
  });
  await deletePrivateFile(orphanStored.storagePath);
  await expectError(
    () => applicationService.applyForJob(js1.id, { jobId: liveJob.id, resumeId: orphanResume.id }),
    [400],
    "JS-006 missing file on server"
  );

  const entBeforeApply = await entitlementService.getEffectiveEntitlements(js1.id);
  assert(entBeforeApply.applicationsUsed === 0, "Failed resume applications must consume 0 quota");

  // Valid application succeeds and creates resume snapshot
  const appCreated = await applicationService.applyForJob(js1.id, {
    jobId: liveJob.id,
    resumeId: js1Resume.id,
    coverLetter: "Ready to join ICU team.",
  });
  const empSnap = await employerApplicationService.getCandidateResumeSnapshot(emp1.id, appCreated.id);
  assert(
    empSnap.fileName === "anjali-cv.pdf" && empSnap.mimeType === "application/pdf",
    "Authorized employer must retrieve valid resume snapshot"
  );
  // Unauthorized emp2 blocked with 404
  await expectError(
    () => employerApplicationService.getCandidateResumeSnapshot(emp2.id, appCreated.id),
    [404],
    "EMP-009 unauthorized employer"
  );
  passed.push("JS-006 & EMP-009: Mandatory owned resume file validation, zero quota leak, snapshot & employer download auth verified");

  // ------------------------------------------------------------------
  // 7. EMP-006: Chat Block, Unblock & Confidential Report
  // ------------------------------------------------------------------
  const conv = await messageService.createOrGetConversation(emp1.id, {
    participantId: js1.id,
    type: "PROFESSIONAL",
  });
  await messageService.sendMessage(emp1.id, conv.id, { content: "Initial interview invite message." });

  // js1 blocks emp1
  const blockedConv = await messageService.blockParticipant(js1.id, conv.id);
  assert(blockedConv.isBlockedByMe === true && blockedConv.messages.length === 1, "Block must preserve history");

  // Blocked participant cannot send messages (403); blocker also cannot send while blocked (403)
  await expectError(
    () => messageService.sendMessage(emp1.id, conv.id, { content: "Blocked ping" }),
    [403],
    "EMP-006 blocked user send"
  );
  await expectError(
    () => messageService.sendMessage(js1.id, conv.id, { content: "Blocker send" }),
    [403],
    "EMP-006 blocker send"
  );

  // Blocked user cannot unblock themselves; block remains active
  await messageService.unblockParticipant(emp1.id, conv.id);
  await expectError(
    () => messageService.sendMessage(emp1.id, conv.id, { content: "Still blocked" }),
    [403],
    "EMP-006 self-unblock must not lift other user's block"
  );

  // Blocker unblocks -> messaging works again
  const unblockedConv = await messageService.unblockParticipant(js1.id, conv.id);
  assert(unblockedConv.isBlockedByMe === false, "Unblock failed");
  const afterUnblock = await messageService.sendMessage(emp1.id, conv.id, { content: "Resumed after unblock." });
  assert(afterUnblock.content === "Resumed after unblock.", "Messaging should resume after unblock");

  // Confidential user report + duplicate open report block + no auto-suspension + admin review
  const rep = await messageService.reportParticipant(js1.id, conv.id, {
    reason: "HARASSMENT",
    description: "Unprofessional conduct in chat.",
  });
  assert(rep.status === "OPEN", "Report status should start OPEN");
  const emp1Reloaded = await prisma.user.findUniqueOrThrow({ where: { id: emp1.id } });
  assert(emp1Reloaded.status === "ACTIVE", "Report must NOT auto-suspend reported account");
  await expectError(
    () => messageService.reportParticipant(js1.id, conv.id, { reason: "SPAM" }),
    [409],
    "EMP-006 duplicate open report"
  );
  const repQueue = await adminService.listUserReports({ status: "OPEN" });
  assert(repQueue.items.some((r) => r.id === rep.id), "Admin moderation queue should list open report");
  const reviewedRep = await adminService.reviewUserReport(adminUser.id, rep.id, {
    status: "RESOLVED",
    adminNotes: "Reviewed and warned.",
  });
  assert(reviewedRep.status === "RESOLVED", "Admin report review failed");
  passed.push("EMP-006: Chat Block, Unblock, history preservation, duplicate report prevention, privacy, and Admin moderation verified");

  // ------------------------------------------------------------------
  // 8. JS-004: Forgot Password token security & production fail-closed without SMTP
  // ------------------------------------------------------------------
  await authService.forgotPassword({ email: js2.email! });
  const resetRaw = "invalid-token-check";
  await expectError(
    () => authService.resetPassword({ token: resetRaw, password: `NewPass@${tag}!12` }),
    [400],
    "JS-004 invalid reset token rejected"
  );
  const prevEnv = env.NODE_ENV;
  (env as { NODE_ENV: string }).NODE_ENV = "production";
  try {
    await expectError(
      () => authService.forgotPassword({ email: js2.email! }),
      [503],
      "JS-004 production fail-closed without SMTP"
    );
  } finally {
    (env as { NODE_ENV: string }).NODE_ENV = prevEnv;
  }
  passed.push("JS-004: Token validation & fail-closed production SMTP check (503) verified");

  console.log("QA_23_BUGS_BACKEND_VERIFIED:");
  for (const line of passed) console.log(" -", line);
}

run()
  .catch((err) => {
    console.error("QA_23_TEST_FAILURE:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(process.exitCode || 0);
  });


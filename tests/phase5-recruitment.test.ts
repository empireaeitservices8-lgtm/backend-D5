if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: phase5-recruitment.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import assert from "node:assert/strict";
import http from "node:http";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import { env } from "../src/config/env";
import { prisma } from "../src/config/database";
import { authService } from "../src/services/auth.service";
import { applicationService } from "../src/services/application.service";
import { employerApplicationService } from "../src/services/employerApplication.service";
import { talentService } from "../src/services/talent.service";
import { messageService } from "../src/services/message.service";
import { deletePrivateFile, savePrivateFile } from "../src/utils/storage";
import employerAppRoutes from "../src/routes/employerApplication.routes";
import { errorHandler } from "../src/middleware/error.middleware";

async function expectStatus(
  fn: () => Promise<unknown>,
  expectedStatus: number,
  label: string
) {
  try {
    await fn();
  } catch (err: unknown) {
    const code = (err as { statusCode?: number }).statusCode;
    assert.equal(
      code,
      expectedStatus,
      `${label}: expected status ${expectedStatus}, got ${code}`
    );
    return;
  }
  assert.fail(`${label}: expected error with status ${expectedStatus} but succeeded`);
}

async function main() {
  const stamp = Date.now();
  const plainPw = "StrongPass@1234";
  const pwHash = await bcrypt.hash(plainPw, 10);
  const createdUserIds: string[] = [];
  const createdPlanIds: string[] = [];
  const storedPaths: string[] = [];

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/v1/employer/applications", employerAppRoutes);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind ephemeral HTTP test server");
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86400_000);

    // Plans: JS Portfolio+Chat, Employer Business, Employer Starter
    const jsPlan = await prisma.membershipPlan.create({
      data: {
        name: `P5 JS Standard ${stamp}`,
        code: `p5-js-std-${stamp}`,
        audience: "JOB_SEEKER",
        description: "P5 JS plan",
        price: 799,
        monthlyPrice: 799,
        yearlyPrice: 7990,
        durationMonths: 3,
        applicationLimit: 40,
        chatAccess: true,
        portfolioAccess: true,
        features: ["40 applications", "Public portfolio"],
        isActive: true,
      },
    });
    const empBizPlan = await prisma.membershipPlan.create({
      data: {
        name: `P5 Emp Business ${stamp}`,
        code: `p5-emp-biz-${stamp}`,
        audience: "EMPLOYER",
        description: "P5 Employer Business",
        price: 4999,
        monthlyPrice: 4999,
        yearlyPrice: 49990,
        durationMonths: 3,
        jobPostLimit: 15,
        viewApplicantsAccess: true,
        talentSearchAccess: true,
        chatAccess: true,
        features: ["Talent search", "Chat"],
        isActive: true,
      },
    });
    const empStarterPlan = await prisma.membershipPlan.create({
      data: {
        name: `P5 Emp Starter ${stamp}`,
        code: `p5-emp-starter-${stamp}`,
        audience: "EMPLOYER",
        description: "P5 Employer Starter",
        price: 1999,
        monthlyPrice: 1999,
        yearlyPrice: 19990,
        durationMonths: 1,
        jobPostLimit: 3,
        viewApplicantsAccess: true,
        talentSearchAccess: false,
        chatAccess: false,
        features: ["3 job posts"],
        isActive: true,
      },
    });
    createdPlanIds.push(jsPlan.id, empBizPlan.id, empStarterPlan.id);

    // Create eligible candidate, unverified candidate, private candidate, and suspended candidate
    const candidate = await prisma.user.create({
      data: {
        fullName: `Meera Nair P5 ${stamp}`,
        email: `p5_cand_${stamp}@test.local`,
        phone: "9876500001",
        passwordHash: pwHash,
        role: "JOB_SEEKER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        jobSeekerProfile: {
          create: {
            designation: "ICU Senior Nurse",
            specialty: "Critical Care",
            experienceYears: 7,
            city: "Kochi",
            state: "Kerala",
            country: "India",
            availability: "Immediate",
            openToWork: true,
            visibleToEmployers: true,
            showContactDetails: false,
            verificationStatus: "VERIFIED",
            education: {
              create: {
                degree: "B.Sc Nursing",
                institution: "Amrita Institute",
                graduationYear: 2018,
              },
            },
            skills: {
              create: [{ name: "Ventilator Care" }, { name: "ACLS" }],
            },
          },
        },
      },
      include: { jobSeekerProfile: true },
    });
    const pendingCandidate = await prisma.user.create({
      data: {
        fullName: `Unverified Doc P5 ${stamp}`,
        email: `p5_unverified_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "JOB_SEEKER",
        status: "ACTIVE",
        isVerified: false,
        jobSeekerProfile: {
          create: {
            designation: "ICU Staff Nurse",
            specialty: "Critical Care",
            experienceYears: 4,
            city: "Kochi",
            state: "Kerala",
            openToWork: true,
            visibleToEmployers: true,
            verificationStatus: "PENDING",
          },
        },
      },
      include: { jobSeekerProfile: true },
    });
    const privateCandidate = await prisma.user.create({
      data: {
        fullName: `Hidden Verified P5 ${stamp}`,
        email: `p5_hidden_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "JOB_SEEKER",
        status: "ACTIVE",
        isVerified: true,
        jobSeekerProfile: {
          create: {
            designation: "ICU Nurse",
            specialty: "Critical Care",
            experienceYears: 5,
            city: "Kochi",
            state: "Kerala",
            visibleToEmployers: false,
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { jobSeekerProfile: true },
    });
    const suspendedCandidate = await prisma.user.create({
      data: {
        fullName: `Suspended P5 ${stamp}`,
        email: `p5_suspended_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "JOB_SEEKER",
        status: "SUSPENDED",
        isVerified: true,
        jobSeekerProfile: {
          create: {
            designation: "ICU Nurse",
            specialty: "Critical Care",
            experienceYears: 8,
            city: "Kochi",
            state: "Kerala",
            visibleToEmployers: true,
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { jobSeekerProfile: true },
    });

    const empBiz = await prisma.user.create({
      data: {
        fullName: "Biz Hospital HR",
        email: `p5_empbiz_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        employerProfile: {
          create: {
            organizationName: `Apollo Kochi P5 ${stamp}`,
            organizationType: "Hospital",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { employerProfile: true },
    });
    const empStarter = await prisma.user.create({
      data: {
        fullName: "Starter Clinic HR",
        email: `p5_empstarter_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        employerProfile: {
          create: {
            organizationName: `Starter Clinic P5 ${stamp}`,
            organizationType: "Clinic",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { employerProfile: true },
    });
    const empUnverified = await prisma.user.create({
      data: {
        fullName: "Unverified HR",
        email: `p5_empunverified_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: false,
        employerProfile: {
          create: {
            organizationName: `Unverified Clinic P5 ${stamp}`,
            organizationType: "Clinic",
            verificationStatus: "PENDING",
          },
        },
      },
      include: { employerProfile: true },
    });

    createdUserIds.push(
      candidate.id,
      pendingCandidate.id,
      privateCandidate.id,
      suspendedCandidate.id,
      empBiz.id,
      empStarter.id,
      empUnverified.id
    );

    // Subscriptions + linked confirmed payments
    const jsSub = await prisma.subscription.create({
      data: {
        userId: candidate.id,
        planId: jsPlan.id,
        status: "ACTIVE",
        billingCycle: "3_MONTHS",
        pricePaid: 799,
        startsAt: now,
        endsAt: nextMonth,
        planNameSnapshot: jsPlan.name,
        planCodeSnapshot: jsPlan.code,
        durationMonthsSnapshot: 3,
        applicationLimitSnapshot: 40,
        chatAccessSnapshot: true,
        portfolioAccessSnapshot: true,
      },
    });
    const bizSub = await prisma.subscription.create({
      data: {
        userId: empBiz.id,
        planId: empBizPlan.id,
        status: "ACTIVE",
        billingCycle: "3_MONTHS",
        pricePaid: 4999,
        startsAt: now,
        endsAt: nextMonth,
        planNameSnapshot: empBizPlan.name,
        planCodeSnapshot: empBizPlan.code,
        durationMonthsSnapshot: 3,
        jobPostLimitSnapshot: 15,
        viewApplicantsAccessSnapshot: true,
        talentSearchAccessSnapshot: true,
        chatAccessSnapshot: true,
      },
    });
    const starterSub = await prisma.subscription.create({
      data: {
        userId: empStarter.id,
        planId: empStarterPlan.id,
        status: "ACTIVE",
        billingCycle: "1_MONTH",
        pricePaid: 1999,
        startsAt: now,
        endsAt: nextMonth,
        planNameSnapshot: empStarterPlan.name,
        planCodeSnapshot: empStarterPlan.code,
        durationMonthsSnapshot: 1,
        jobPostLimitSnapshot: 3,
        viewApplicantsAccessSnapshot: true,
        talentSearchAccessSnapshot: false,
        chatAccessSnapshot: false,
      },
    });
    await prisma.payment.createMany({
      data: [
        {
          userId: candidate.id,
          subscriptionId: jsSub.id,
          provider: "RAZORPAY",
          transactionRef: `TXN_P5_JS_${stamp}`,
          invoiceNumber: `INV_P5_JS_${stamp}`,
          amount: 799,
          status: "CONFIRMED",
          isTestPayment: false,
          paidAt: now,
        },
        {
          userId: empBiz.id,
          subscriptionId: bizSub.id,
          provider: "RAZORPAY",
          transactionRef: `TXN_P5_BIZ_${stamp}`,
          invoiceNumber: `INV_P5_BIZ_${stamp}`,
          amount: 4999,
          status: "CONFIRMED",
          isTestPayment: false,
          paidAt: now,
        },
        {
          userId: empStarter.id,
          subscriptionId: starterSub.id,
          provider: "RAZORPAY",
          transactionRef: `TXN_P5_STR_${stamp}`,
          invoiceNumber: `INV_P5_STR_${stamp}`,
          amount: 1999,
          status: "CONFIRMED",
          isTestPayment: false,
          paidAt: now,
        },
      ],
    });

    // Store candidate resume + credentials (verified, pending, rejected, expired) + foreign credential
    const pdfBuf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
    const resumeStored = await savePrivateFile({
      folder: "resumes",
      ownerId: candidate.jobSeekerProfile!.id,
      originalName: "meera-cv.pdf",
      buffer: pdfBuf,
      extension: "pdf",
    });
    const credStored = await savePrivateFile({
      folder: "credentials",
      ownerId: candidate.jobSeekerProfile!.id,
      originalName: "knmc-reg.pdf",
      buffer: pdfBuf,
      extension: "pdf",
    });
    storedPaths.push(resumeStored.storagePath, credStored.storagePath);

    const resume = await prisma.resume.create({
      data: {
        jobSeekerId: candidate.jobSeekerProfile!.id,
        name: "Meera ICU Resume",
        fileName: resumeStored.safeFileName,
        storagePath: resumeStored.storagePath,
        mimeType: "application/pdf",
        fileSize: pdfBuf.length,
        isDefault: true,
      },
    });
    const verifiedCred = await prisma.credentialDocument.create({
      data: {
        jobSeekerId: candidate.jobSeekerProfile!.id,
        type: "NURSING_COUNCIL_REGISTRATION",
        title: "KNMC ICU Licence",
        issuingAuthority: "Kerala Nurses Council",
        registrationNumber: `KNMC-${stamp}`,
        issueDate: new Date("2020-01-01"),
        expiryDate: new Date("2030-01-01"),
        fileName: credStored.safeFileName,
        storagePath: credStored.storagePath,
        mimeType: "application/pdf",
        fileSize: pdfBuf.length,
        status: "VERIFIED",
        verifiedAt: now,
      },
    });
    const rejectedCred = await prisma.credentialDocument.create({
      data: {
        jobSeekerId: candidate.jobSeekerProfile!.id,
        type: "PROFESSIONAL_LICENSE",
        title: "Blurred Old Licence",
        issuingAuthority: "State Board",
        registrationNumber: `OLD-${stamp}`,
        issueDate: new Date("2020-01-01"),
        fileName: credStored.safeFileName,
        storagePath: credStored.storagePath,
        mimeType: "application/pdf",
        fileSize: pdfBuf.length,
        status: "REJECTED",
        rejectionReason: "Unreadable scan",
      },
    });
    const pendingCred = await prisma.credentialDocument.create({
      data: {
        jobSeekerId: candidate.jobSeekerProfile!.id,
        type: "TRAINING_CERTIFICATE",
        title: "ACLS Pending Cert",
        issuingAuthority: "AHA",
        registrationNumber: `AHA-${stamp}`,
        issueDate: new Date("2025-01-01"),
        fileName: credStored.safeFileName,
        storagePath: credStored.storagePath,
        mimeType: "application/pdf",
        fileSize: pdfBuf.length,
        status: "PENDING",
      },
    });
    const foreignCred = await prisma.credentialDocument.create({
      data: {
        jobSeekerId: pendingCandidate.jobSeekerProfile!.id,
        type: "PROFESSIONAL_LICENSE",
        title: "Foreign Cred",
        issuingAuthority: "Board",
        registrationNumber: `FOR-${stamp}`,
        issueDate: new Date("2022-01-01"),
        fileName: credStored.safeFileName,
        storagePath: credStored.storagePath,
        mimeType: "application/pdf",
        fileSize: pdfBuf.length,
        status: "VERIFIED",
      },
    });

    // Published job requiring certification + published job without required cert + draft job
    const jobWithReqCert = await prisma.job.create({
      data: {
        employerId: empBiz.employerProfile!.id,
        title: `Senior ICU Nurse P5 ${stamp}`,
        specialty: "Critical Care",
        description: "ICU critical care position requiring active registration.",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        vacancies: 2,
        status: "PUBLISHED",
        publishedAt: now,
        certifications: {
          create: { name: "Valid Nursing Council Registration", isRequired: true },
        },
      },
    });
    const jobDraft = await prisma.job.create({
      data: {
        employerId: empBiz.employerProfile!.id,
        title: `Draft ICU Job ${stamp}`,
        specialty: "Critical Care",
        description: "Unpublished draft job",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        status: "DRAFT",
      },
    });

    // --------------------------------------------------------
    // TASK 3 & 4: Talent Search + Saved Searches + Security
    // --------------------------------------------------------
    await expectStatus(
      () => talentService.searchTalent(empStarter.id, { search: candidate.fullName }),
      403,
      "Starter employer blocked from Talent Search"
    );
    await expectStatus(
      () => talentService.listSavedSearches(empStarter.id),
      403,
      "Starter employer blocked from Saved Searches"
    );

    const talentRes = await talentService.searchTalent(empBiz.id, {
      search: `Meera Nair P5 ${stamp}`,
      specialty: "Critical Care",
      qualification: "B.Sc Nursing",
      location: "Kochi",
      availability: "Immediate",
      minExperience: 5,
      verifiedOnly: "true",
      openToWorkOnly: "true",
      sort: "EXPERIENCE_DESC",
    });
    assert.equal(talentRes.total, 1);
    assert.equal(talentRes.items[0].id, candidate.jobSeekerProfile!.id);
    assert.equal(talentRes.items[0].hasPublicPortfolio, true);
    assert.equal(talentRes.items[0].email, undefined, "Private contact must stay hidden");
    assert.equal(talentRes.items[0].phone, undefined, "Private phone must stay hidden");

    // Ensure unverified, hidden, and suspended candidates are NEVER returned even on broad filter
    const broadRes = await talentService.searchTalent(empBiz.id, {
      specialty: "Critical Care",
      location: "Kochi",
      limit: 50,
    });
    const returnedIds = new Set(broadRes.items.map((i) => i.id));
    assert(!returnedIds.has(pendingCandidate.jobSeekerProfile!.id), "Unverified professional leaked");
    assert(!returnedIds.has(privateCandidate.jobSeekerProfile!.id), "Non-discoverable professional leaked");
    assert(!returnedIds.has(suspendedCandidate.jobSeekerProfile!.id), "Suspended professional leaked");

    // Rating filter (4+) excludes unrated professionals without fabricating scores
    const ratingRes = await talentService.searchTalent(empBiz.id, {
      search: `Meera Nair P5 ${stamp}`,
      minRating: 4,
    });
    assert.equal(ratingRes.total, 0);
    assert.equal(ratingRes.ratingFilterSupported, true);

    // Get candidate profile & shortlist & message
    const profView = await talentService.getTalentProfile(
      empBiz.id,
      candidate.jobSeekerProfile!.id
    );
    assert.equal(profView.hasPublicPortfolio, true);
    assert.equal(profView.verifiedCredentials.length, 1);
    await expectStatus(
      () =>
        talentService.getTalentProfile(
          empBiz.id,
          suspendedCandidate.jobSeekerProfile!.id
        ),
      404,
      "Suspended candidate profile must be blocked"
    );

    // Saved searches CRUD + execute + cross-employer ownership
    const createdSearch = await talentService.createSavedSearch(empBiz.id, {
      name: "Kochi ICU Verified",
      criteria: {
        search: `Meera Nair P5 ${stamp}`,
        specialty: "Critical Care",
        minExperience: 5,
      },
    });
    const savedList = await talentService.listSavedSearches(empBiz.id);
    assert.equal(savedList.length, 1);
    const executed = await talentService.executeSavedSearch(
      empBiz.id,
      createdSearch.id,
      {}
    );
    assert.equal(executed.total, 1);
    const renamed = await talentService.updateSavedSearch(
      empBiz.id,
      createdSearch.id,
      { name: "Renamed ICU Search" }
    );
    assert.equal(renamed.name, "Renamed ICU Search");

    // Shortlist & message
    await talentService.saveCandidate(empBiz.id, candidate.jobSeekerProfile!.id, {
      notes: "Strong ACLS background",
    });
    const conv = await messageService.createOrGetConversation(
      empBiz.id,
      { participantId: candidate.id, type: "PROFESSIONAL" }
    );
    assert(conv.id, "Employer Business must be able to message discovered candidate");

    // --------------------------------------------------------
    // TASK 5: Invitation workflow (no auto-apply / duplicate checks)
    // --------------------------------------------------------
    await expectStatus(
      () =>
        talentService.sendInvitation(empUnverified.id, {
          jobId: jobWithReqCert.id,
          jobSeekerId: candidate.jobSeekerProfile!.id,
          message: "Please consider joining our team.",
        }),
      403,
      "Unverified employer cannot invite"
    );
    await expectStatus(
      () =>
        talentService.sendInvitation(empBiz.id, {
          jobId: jobDraft.id,
          jobSeekerId: candidate.jobSeekerProfile!.id,
          message: "Please consider joining our draft role.",
        }),
      404,
      "Draft job cannot be used for invitations"
    );

    const inv = await talentService.sendInvitation(empBiz.id, {
      jobId: jobWithReqCert.id,
      jobSeekerId: candidate.jobSeekerProfile!.id,
      message: "We would love to interview you for Senior ICU Nurse.",
    });
    assert.equal(inv.status, "PENDING");
    await expectStatus(
      () =>
        talentService.sendInvitation(empBiz.id, {
          jobId: jobWithReqCert.id,
          jobSeekerId: candidate.jobSeekerProfile!.id,
          message: "Duplicate invitation attempt message.",
        }),
      409,
      "Duplicate active invitation blocked"
    );

    // Ensure invitation created ZERO applications
    assert.equal(await applicationService.getAppliedJobIds(candidate.id).then((ids) => ids.length), 0);

    // Job Seeker receives notification and accepts invitation
    const invNote = await prisma.notification.findFirst({
      where: { userId: candidate.id, type: "JOB_INVITATION" },
    });
    assert(invNote, "Job seeker notification missing for invitation");

    const acceptedInv = await talentService.respondToInvitation(
      candidate.id,
      inv.id,
      { status: "ACCEPTED", responseMessage: "Submitting application now." }
    );
    assert.equal(acceptedInv.status, "ACCEPTED");
    const invDetails = await talentService.getJobSeekerInvitationDetails(
      candidate.id,
      inv.id
    );
    assert.equal(invDetails.hasApplied, false);

    // --------------------------------------------------------
    // TASK 2: Application with Resume + Credential Validation + Secure Employer Download
    // --------------------------------------------------------
    await expectStatus(
      () =>
        applicationService.applyForJob(candidate.id, {
          jobId: jobWithReqCert.id,
          resumeId: resume.id,
          credentialIds: [],
        }),
      400,
      "Job requiring certifications must reject missing credentials"
    );
    await expectStatus(
      () =>
        applicationService.applyForJob(candidate.id, {
          jobId: jobWithReqCert.id,
          resumeId: resume.id,
          credentialIds: [foreignCred.id],
        }),
      400,
      "Foreign credential blocked"
    );
    await expectStatus(
      () =>
        applicationService.applyForJob(candidate.id, {
          jobId: jobWithReqCert.id,
          resumeId: resume.id,
          credentialIds: [rejectedCred.id],
        }),
      400,
      "Rejected credential blocked"
    );
    await expectStatus(
      () =>
        applicationService.applyForJob(candidate.id, {
          jobId: jobWithReqCert.id,
          resumeId: resume.id,
          credentialIds: [pendingCred.id],
        }),
      400,
      "Only PENDING credential without verified licence rejected for required-cert job"
    );

    const jsAppsBefore = await prisma.subscription.findUniqueOrThrow({
      where: { id: jsSub.id },
      select: { applicationsUsed: true },
    });
    assert.equal(jsAppsBefore.applicationsUsed, 0, "Failed credential checks must consume 0 quota");

    const submittedApp = await applicationService.applyForJob(candidate.id, {
      jobId: jobWithReqCert.id,
      resumeId: resume.id,
      credentialIds: [verifiedCred.id],
      coverLetter: "8 years ICU ventilator care experience.",
    });
    assert.equal(submittedApp.submittedCredentials.length, 1);
    assert.equal(
      submittedApp.submittedCredentials[0].registrationNumber,
      verifiedCred.registrationNumber
    );

    // Invitation details now reflect hasApplied = true, and duplicate invite rejected
    const invAfterApply = await talentService.getJobSeekerInvitationDetails(
      candidate.id,
      inv.id
    );
    assert.equal(invAfterApply.hasApplied, true);
    await expectStatus(
      () =>
        talentService.sendInvitation(empBiz.id, {
          jobId: jobWithReqCert.id,
          jobSeekerId: candidate.jobSeekerProfile!.id,
          message: "Invite after already applied",
        }),
      409,
      "Cannot invite candidate who has already applied"
    );

    // Employer views application details & securely downloads/previews submitted credential
    const empAppDetail = await employerApplicationService.getApplicationById(
      empBiz.id,
      submittedApp.id
    );
    assert.equal(empAppDetail.submittedCredentials.length, 1);
    const credRecordId = empAppDetail.submittedCredentials[0].id;

    const bizSession = await authService.login({
      email: empBiz.email!,
      password: plainPw,
      role: "EMPLOYER",
    });
    const starterSession = await authService.login({
      email: empStarter.email!,
      password: plainPw,
      role: "EMPLOYER",
    });

    const unauthDownload = await fetch(
      `${baseUrl}/api/v1/employer/applications/${submittedApp.id}/credentials/${credRecordId}/download`
    );
    assert.equal(unauthDownload.status, 401);

    const foreignDownload = await fetch(
      `${baseUrl}/api/v1/employer/applications/${submittedApp.id}/credentials/${credRecordId}/download`,
      { headers: { Cookie: `${env.COOKIE_NAME}=${starterSession.token}` } }
    );
    assert.equal(foreignDownload.status, 404);

    const authDownload = await fetch(
      `${baseUrl}/api/v1/employer/applications/${submittedApp.id}/credentials/${credRecordId}/download?preview=true`,
      { headers: { Cookie: `${env.COOKIE_NAME}=${bizSession.token}` } }
    );
    assert.equal(authDownload.status, 200);
    assert.equal(authDownload.headers.get("content-type"), "application/pdf");
    const dlBytes = Buffer.from(await authDownload.arrayBuffer());
    assert.equal(dlBytes.subarray(0, 5).toString("ascii"), "%PDF-");

    await talentService.deleteSavedSearch(empBiz.id, createdSearch.id);
    assert.equal((await talentService.listSavedSearches(empBiz.id)).length, 0);

    console.log(
      "PHASE5_RECRUITMENT_VERIFIED: Application credentials + secure download, Talent Search + visibility exclusions, Saved Searches CRUD/execute, and Invitations -> Apply workflow passed."
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const sp of storedPaths) await deletePrivateFile(sp);
    if (createdUserIds.length) {
      await prisma.jobApplication
        .deleteMany({
          where: {
            OR: [
              { jobSeeker: { userId: { in: createdUserIds } } },
              { job: { employer: { userId: { in: createdUserIds } } } },
            ],
          },
        })
        .catch(() => {});
      await prisma.job
        .deleteMany({ where: { employer: { userId: { in: createdUserIds } } } })
        .catch(() => {});
      await prisma.payment
        .deleteMany({ where: { userId: { in: createdUserIds } } })
        .catch(() => {});
      await prisma.subscription
        .deleteMany({ where: { userId: { in: createdUserIds } } })
        .catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    if (createdPlanIds.length) {
      await prisma.membershipPlan.deleteMany({ where: { id: { in: createdPlanIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("PHASE5_TEST_FAILED:", err);
  process.exit(1);
});


import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { prisma } from "../src/config/database";
import { dashboardOverviewService } from "../src/services/dashboardOverview.service";
import { adminService } from "../src/services/admin.service";
import { deletePrivateFile, savePrivateFile } from "../src/utils/storage";

async function main() {
  const stamp = Date.now();
  const pw = await bcrypt.hash("StrongPass@1234", 10);
  const createdUserIds: string[] = [];
  const createdPlanIds: string[] = [];
  const storedPaths: string[] = [];

  try {
    const jsPlan = await prisma.membershipPlan.create({
      data: {
        name: `P4 JS Plan ${stamp}`,
        code: `p4-js-${stamp}`,
        audience: "JOB_SEEKER",
        description: "Phase 4 Job Seeker test plan",
        price: 299,
        monthlyPrice: 299,
        yearlyPrice: 2990,
        durationMonths: 1,
        applicationLimit: 10,
        jobPostLimit: 0,
        chatAccess: true,
        features: ["10 applications"],
        isActive: true,
      },
    });
    const empPlan = await prisma.membershipPlan.create({
      data: {
        name: `P4 Emp Plan ${stamp}`,
        code: `p4-emp-${stamp}`,
        audience: "EMPLOYER",
        description: "Phase 4 Employer test plan",
        price: 1999,
        monthlyPrice: 1999,
        yearlyPrice: 19990,
        durationMonths: 1,
        applicationLimit: 0,
        jobPostLimit: 5,
        viewApplicantsAccess: true,
        features: ["5 job posts"],
        isActive: true,
      },
    });
    createdPlanIds.push(jsPlan.id, empPlan.id);

    const seeker = await prisma.user.create({
      data: {
        fullName: "Phase Four Seeker",
        email: `p4_js_${stamp}@test.local`,
        passwordHash: pw,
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
    const emp = await prisma.user.create({
      data: {
        fullName: "Phase Four Employer",
        email: `p4_emp_${stamp}@test.local`,
        passwordHash: pw,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        employerProfile: {
          create: {
            organizationName: `P4 Hospital ${stamp}`,
            organizationType: "Hospital",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { employerProfile: true },
    });
    createdUserIds.push(seeker.id, emp.id);

    // Activate subscriptions expiring in 4 days (should count toward expiringSubscriptions)
    const now = new Date();
    const fourDaysLater = new Date(now.getTime() + 4 * 86400_000);
    const seekerSub = await prisma.subscription.create({
      data: {
        userId: seeker.id,
        planId: jsPlan.id,
        status: "ACTIVE",
        billingCycle: "MONTHLY",
        startsAt: now,
        endsAt: fourDaysLater,
        planNameSnapshot: jsPlan.name,
        planCodeSnapshot: jsPlan.code,
        pricePaid: 299,
        currency: "INR",
        durationMonthsSnapshot: 1,
        applicationLimitSnapshot: 10,
        applicationsUsed: 1,
        chatAccessSnapshot: true,
        isTestSubscription: false,
      },
    });
    const empSub = await prisma.subscription.create({
      data: {
        userId: emp.id,
        planId: empPlan.id,
        status: "ACTIVE",
        billingCycle: "MONTHLY",
        startsAt: now,
        endsAt: fourDaysLater,
        planNameSnapshot: empPlan.name,
        planCodeSnapshot: empPlan.code,
        pricePaid: 1999,
        currency: "INR",
        durationMonthsSnapshot: 1,
        jobPostLimitSnapshot: 5,
        jobPostsUsed: 1,
        jobPostsReserved: 1,
        viewApplicantsAccessSnapshot: true,
        isTestSubscription: false,
      },
    });

    // Save real confirmed payments linked to subscriptions vs a 50,000 test payment
    await prisma.payment.create({
      data: {
        userId: seeker.id,
        subscriptionId: seekerSub.id,
        transactionRef: `TXN_P4_REAL_JS_${stamp}`,
        invoiceNumber: `INV_P4_REAL_JS_${stamp}`,
        amount: 299,
        currency: "INR",
        status: "CONFIRMED",
        provider: "RAZORPAY",
        isTestPayment: false,
        paidAt: now,
      },
    });
    await prisma.payment.create({
      data: {
        userId: emp.id,
        subscriptionId: empSub.id,
        transactionRef: `TXN_P4_REAL_EMP_${stamp}`,
        invoiceNumber: `INV_P4_REAL_EMP_${stamp}`,
        amount: 1999,
        currency: "INR",
        status: "CONFIRMED",
        provider: "RAZORPAY",
        isTestPayment: false,
        paidAt: now,
      },
    });
    await prisma.payment.create({
      data: {
        userId: emp.id,
        transactionRef: `TXN_P4_TEST_${stamp}`,
        invoiceNumber: `INV_P4_TEST_${stamp}`,
        amount: 50000,
        currency: "INR",
        status: "CONFIRMED",
        provider: "TEST_GATEWAY",
        isTestPayment: true,
        paidAt: now,
      },
    });

    // Upload resume & add jobs + application
    const stored = await savePrivateFile({
      folder: "resumes",
      ownerId: seeker.jobSeekerProfile!.id,
      originalName: "p4.pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
      extension: "pdf",
    });
    storedPaths.push(stored.storagePath);
    const resume = await prisma.resume.create({
      data: {
        jobSeekerId: seeker.jobSeekerProfile!.id,
        name: "P4 CV",
        fileName: stored.safeFileName,
        storagePath: stored.storagePath,
        mimeType: "application/pdf",
        fileSize: 16,
        isDefault: true,
      },
    });
    await prisma.credentialDocument.create({
      data: {
        jobSeekerId: seeker.jobSeekerProfile!.id,
        type: "NURSING_COUNCIL_REGISTRATION",
        title: "P4 License",
        issuingAuthority: "Kerala Nurses and Midwives Council",
        registrationNumber: `KNMC-P4-${stamp}`,
        issueDate: now,
        fileName: "lic.pdf",
        storagePath: stored.storagePath,
        mimeType: "application/pdf",
        fileSize: 16,
        status: "VERIFIED",
      },
    });

    const pubJob = await prisma.job.create({
      data: {
        employerId: emp.employerProfile!.id,
        title: `P4 Pub Job ${stamp}`,
        specialty: "Critical Care",
        description: "P4 published role",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        vacancies: 2,
        status: "PUBLISHED",
        publishedAt: now,
      },
    });
    await prisma.job.create({
      data: {
        employerId: emp.employerProfile!.id,
        title: `P4 Pending Job ${stamp}`,
        specialty: "Critical Care",
        description: "P4 pending role",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        vacancies: 1,
        status: "PENDING_APPROVAL",
        submittedAt: now,
      },
    });
    await prisma.job.create({
      data: {
        employerId: emp.employerProfile!.id,
        title: `P4 Rejected Job ${stamp}`,
        specialty: "Critical Care",
        description: "P4 rejected role",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        vacancies: 1,
        status: "REJECTED",
        rejectionReason: "Incomplete JD",
      },
    });

    await prisma.jobApplication.create({
      data: {
        jobId: pubJob.id,
        jobSeekerId: seeker.jobSeekerProfile!.id,
        resumeId: resume.id,
        status: "SHORTLISTED",
      },
    });
    await prisma.savedJob.create({
      data: { jobId: pubJob.id, jobSeekerId: seeker.jobSeekerProfile!.id },
    });

    // 1. Verify Job Seeker overview
    const jsOverview = await dashboardOverviewService.getJobSeekerOverview(seeker.id);
    assert.equal(jsOverview.membership.planName, jsPlan.name);
    assert.equal(jsOverview.membership.applicationsRemaining, 9);
    assert.equal(jsOverview.resumeStatus.uploadedCount, 1);
    assert.equal(jsOverview.resumeStatus.hasResume, true);
    assert.equal(jsOverview.credentialSummary.verifiedCount, 1);
    assert.equal(jsOverview.stats.totalApplications, 1);
    assert.equal(jsOverview.stats.shortlistedApplications, 1);
    assert.equal(jsOverview.stats.savedJobsCount, 1);

    // 2. Verify Employer overview
    const empOverview = await dashboardOverviewService.getEmployerOverview(emp.id);
    assert.equal(empOverview.membership.planName, empPlan.name);
    assert.equal(empOverview.membership.jobPostsRemaining, 3);
    assert.equal(empOverview.stats.publishedJobs, 1);
    assert.equal(empOverview.stats.pendingApprovalJobs, 1);
    assert.equal(empOverview.stats.rejectedJobs, 1);
    assert.equal(empOverview.stats.totalApplications, 1);
    assert.equal(empOverview.stats.shortlistedCandidates, 1);
    assert.equal(empOverview.stats.applicationsLast7Days, 1);
    assert.equal(empOverview.weeklyApplications.length, 4);

    // 3. Verify Admin overview excludes 50,000 TEST_GATEWAY payment and includes real 299 payment
    const adminOverview = await adminService.getOverview();
    assert(adminOverview.stats.pendingJobApprovals >= 1);
    assert(adminOverview.stats.expiringSubscriptions >= 2);
    assert(adminOverview.stats.monthlyConfirmedRevenue >= 2298);
    assert(
      adminOverview.stats.monthlyConfirmedRevenue < 50000,
      `Test payment of 50000 leaked into monthlyConfirmedRevenue (${adminOverview.stats.monthlyConfirmedRevenue})`
    );
    assert(
      adminOverview.stats.confirmedRevenue < 50000,
      `Test payment of 50000 leaked into confirmedRevenue (${adminOverview.stats.confirmedRevenue})`
    );
    assert.equal(adminOverview.monthlyRevenueChart.length, 6);

    console.log("PHASE4_DASHBOARDS_VERIFIED: Job Seeker, Employer, and Admin real DB metrics + test payment exclusion passed.");
  } finally {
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
        .deleteMany({
          where: { employer: { userId: { in: createdUserIds } } },
        })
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
  console.error("PHASE4_DASHBOARD_TEST_FAILED:", err);
  process.exit(1);
});

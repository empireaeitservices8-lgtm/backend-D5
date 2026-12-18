if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: phase9-10-news-events.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import assert from "node:assert/strict";
import { prisma } from "../src/config/database";
import { authService } from "../src/services/auth.service";
import { memberNewsService } from "../src/services/memberNews.service";
import { organizerEventService } from "../src/services/organizerEvent.service";
import { contentService } from "../src/services/content.service";
import { adminService } from "../src/services/admin.service";

async function expectStatus(
  fn: () => Promise<unknown>,
  expectedStatus: number,
  label: string
) {
  try {
    await fn();
  } catch (err: unknown) {
    const code = (err as { statusCode?: number }).statusCode;
    assert.equal(code, expectedStatus, `${label}: expected ${expectedStatus}, got ${code}`);
    return;
  }
  assert.fail(`${label}: expected ${expectedStatus} error but succeeded`);
}

async function main() {
  const stamp = Date.now();
  const createdUserIds: string[] = [];
  const createdPlanIds: string[] = [];
  const createdNewsIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdCourseIds: string[] = [];

  try {
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86400_000);
    const in12Hours = new Date(now.getTime() + 12 * 3600_000);
    const in24Hours = new Date(now.getTime() + 24 * 3600_000);
    const in48Hours = new Date(now.getTime() + 48 * 3600_000);

    // Seed plans (newsPostAccess = true & false)
    const newsPlan = await prisma.membershipPlan.create({
      data: {
        name: `P9 JS News ${stamp}`,
        code: `p9-news-${stamp}`,
        audience: "JOB_SEEKER",
        description: "News + Applications",
        price: 299,
        monthlyPrice: 299,
        yearlyPrice: 2990,
        durationMonths: 1,
        applicationLimit: 10,
        newsPostAccess: true,
        features: ["News posting"],
        isActive: true,
      },
    });
    const noNewsPlan = await prisma.membershipPlan.create({
      data: {
        name: `P9 NoNews ${stamp}`,
        code: `p9-nonews-${stamp}`,
        audience: "JOB_SEEKER",
        description: "No News",
        price: 199,
        monthlyPrice: 199,
        yearlyPrice: 1990,
        durationMonths: 1,
        applicationLimit: 5,
        newsPostAccess: false,
        features: ["Limited"],
        isActive: true,
      },
    });
    createdPlanIds.push(newsPlan.id, noNewsPlan.id);

    const admin = await prisma.user.create({
      data: {
        email: `p9-admin-${stamp}@example.com`,
        passwordHash: "$2b$10$dummyhashfortestingonly12345678901234567890",
        role: "ADMIN",
        status: "ACTIVE",
        isVerified: true,
        fullName: "Phase9 Moderator",
        adminProfile: { create: { designation: "Chief Editor" } },
      },
    });
    createdUserIds.push(admin.id);

    const makeSeeker = async (tag: string, displayName: string, plan: typeof newsPlan | null) => {
      const reg = await authService.register({
        fullName: `Member ${displayName}`,
        email: `p9-js-${tag}-${stamp}@example.com`,
        password: "StrongPass@1234",
        role: "JOB_SEEKER",
        designation: "Consultant Nurse",
        acceptTerms: true,
      });
      createdUserIds.push(reg.user.id);
      if (plan) {
        await prisma.subscription.create({
          data: {
            userId: reg.user.id,
            planId: plan.id,
            billingCycle: "MONTHLY",
            pricePaid: Number(plan.price),
            status: "ACTIVE",
            startsAt: now,
            endsAt: nextMonth,
            planNameSnapshot: plan.name,
            planCodeSnapshot: plan.code,
            priceSnapshot: Number(plan.price),
            durationMonthsSnapshot: 1,
            applicationLimitSnapshot: plan.applicationLimit,
            newsPostAccessSnapshot: plan.newsPostAccess,
            isTestSubscription: false,
            payments: {
              create: {
                userId: reg.user.id,
                provider: "TEST_GATEWAY",
                transactionRef: `tx-p9-${tag}-${stamp}`,
                invoiceNumber: `INV-P9-${tag}-${stamp}`,
                amount: Number(plan.price),
                status: "CONFIRMED",
                isTestPayment: false,
                paidAt: now,
              },
            },
          },
        });
      }
      return reg.user;
    };

    const makeEmployer = async (tag: string, verified: boolean) => {
      const reg = await authService.register({
        fullName: `Organizer ${tag}`,
        email: `p10-emp-${tag}-${stamp}@example.com`,
        password: "StrongPass@1234",
        role: "EMPLOYER",
        organizationName: `Org ${tag} ${stamp}`,
        organizationType: "Hospital",
        acceptTerms: true,
      });
      createdUserIds.push(reg.user.id);
      if (verified) {
        await prisma.employerProfile.update({
          where: { userId: reg.user.id },
          data: { verificationStatus: "VERIFIED" },
        });
      }
      return reg.user;
    };

    const author = await makeSeeker("author", "Author", newsPlan);
    const nonNewsUser = await makeSeeker("nonews", "Reader", noNewsPlan);
    const seekers = await Promise.all([
      makeSeeker("s1", "One", newsPlan),
      makeSeeker("s2", "Two", newsPlan),
      makeSeeker("s3", "Three", newsPlan),
      makeSeeker("s4", "Four", newsPlan),
      makeSeeker("s5", "Five", newsPlan),
    ]);
    const verifiedOrg = await makeEmployer("ver", true);
    const pendingOrg = await makeEmployer("pend", false);

    // ==================== PHASE 9: HEALTHCARE NEWS ====================
    await expectStatus(
      () =>
        memberNewsService.createSubmission(nonNewsUser.id, {
          title: "Blocked without news entitlement",
          category: "Healthcare Policy",
          summary: "Summary text for testing news entitlement.",
          content: "Full content that must be blocked for ineligible plans.",
          submitNow: true,
        }),
      403,
      "News posting restricted when entitlement disabled"
    );

    const draftArt = await memberNewsService.createSubmission(author.id, {
      title: `Sepsis Protocol Update ${stamp}`,
      category: "Medical Research",
      summary: "Evidence-based early fluid and antibiotic bundle update.",
      content: "Detailed clinical review covering 1-hour bundle compliance across emergency departments.",
      submitNow: false,
    });
    createdNewsIds.push(draftArt.id);
    assert.equal(draftArt.status, "DRAFT");

    // Draft hidden from public
    await expectStatus(
      () => contentService.getPublishedNewsBySlug(draftArt.slug),
      404,
      "Draft news hidden publicly"
    );

    await memberNewsService.updateSubmission(author.id, draftArt.id, {
      title: `Sepsis Protocol 2026 Update ${stamp}`,
      submitNow: true,
    });

    // Pending article hidden from public
    const pendingPub = await contentService.listPublishedNews({
      search: `Sepsis Protocol 2026 Update ${stamp}`,
    });
    assert.equal(pendingPub.items.length, 0, "Pending article hidden from public listing");

    // Future scheduled article stays hidden until scheduledAt passes
    const schedArt = await memberNewsService.createSubmission(author.id, {
      title: `Scheduled Future Policy ${stamp}`,
      category: "Healthcare Policy",
      summary: "Upcoming nursing ratio policy brief for next week.",
      content: "Comprehensive staffing guidance scheduled for publication later.",
      submitNow: true,
    });
    createdNewsIds.push(schedArt.id);
    await adminService.approveNews(admin.id, schedArt.id, {
      scheduledAt: in48Hours.toISOString(),
    });
    await expectStatus(
      () => contentService.getPublishedNewsBySlug(schedArt.slug),
      404,
      "Scheduled future article must not appear early"
    );

    // Reject & Resubmit workflow
    const rejArt = await memberNewsService.createSubmission(author.id, {
      title: `Draft For Revision ${stamp}`,
      category: "Career Tips",
      summary: "Draft article summary pending editorial check.",
      content: "Content that needs citation edits before publishing publicly.",
      submitNow: true,
    });
    createdNewsIds.push(rejArt.id);
    await expectStatus(
      () => adminService.rejectNews(admin.id, rejArt.id, "no"),
      400,
      "Rejection requires valid reason"
    );
    const rejected = await adminService.rejectNews(
      admin.id,
      rejArt.id,
      "Please include clinical guideline source."
    );
    assert.equal(rejected.status, "REJECTED");
    const resubmitted = await memberNewsService.updateSubmission(author.id, rejArt.id, {
      content: "Updated article content citing WHO and ICMR clinical guidelines in detail.",
      submitNow: true,
    });
    assert.equal(resubmitted.status, "PENDING_APPROVAL");

    // Approve & Pin immediate article
    await adminService.approveNews(admin.id, draftArt.id, {
      isPinned: true,
      isFeatured: true,
    });

    // Duplicate-view prevention
    const view1 = await contentService.getPublishedNewsBySlug(
      draftArt.slug,
      `user:${seekers[0].id}`,
      seekers[0].id
    );
    assert.equal(view1.viewCount, 1);
    assert.equal(view1.isPinned, true);
    const viewDup = await contentService.getPublishedNewsBySlug(
      draftArt.slug,
      `user:${seekers[0].id}`,
      seekers[0].id
    );
    assert.equal(viewDup.viewCount, 1, "Duplicate view by same user ignored");
    const view2 = await contentService.getPublishedNewsBySlug(
      draftArt.slug,
      `user:${seekers[1].id}`,
      seekers[1].id
    );
    assert.equal(view2.viewCount, 2, "Unique reader increments view count");

    // Bookmark & Saved Articles
    await memberNewsService.bookmarkArticle(seekers[0].id, draftArt.id);
    const savedList = await memberNewsService.listBookmarks(seekers[0].id);
    assert.ok(savedList.items.some((b) => b.article.id === draftArt.id));
    await memberNewsService.removeBookmark(seekers[0].id, draftArt.id);
    const savedAfterRemove = await memberNewsService.listBookmarks(seekers[0].id);
    assert.ok(!savedAfterRemove.items.some((b) => b.article.id === draftArt.id));

    // ==================== PHASE 10: EVENTS & COURSES ====================
    // Unverified employer blocked from organizer submissions
    await expectStatus(
      () =>
        organizerEventService.createEventSubmission(pendingOrg.id, {
          title: "Unverified Job Fair",
          description: "Attempting to host without verification.",
          category: "JOB_FAIR",
          mode: "ONLINE",
          startDate: in12Hours.toISOString(),
          location: "Online",
          duration: "2 Hours",
          price: 0,
          submitNow: true,
        }),
      403,
      "Unverified employer cannot submit events"
    );

    // Date & deadline validation
    await expectStatus(
      () =>
        organizerEventService.createEventSubmission(verifiedOrg.id, {
          title: "Invalid Deadline Event",
          description: "Deadline later than event start must fail.",
          category: "WORKSHOP",
          mode: "ONLINE",
          startDate: in12Hours.toISOString(),
          registrationDeadline: in24Hours.toISOString(),
          location: "Online",
          duration: "2 Hours",
          price: 0,
          capacity: 10,
          submitNow: true,
        }),
      400,
      "Registration deadline after startDate rejected"
    );

    // Verified Employer submits free Job Fair with capacity = 2 (starts in 12h for reminder test)
    const fair = await organizerEventService.createEventSubmission(verifiedOrg.id, {
      title: `Kerala Healthcare Job Fair ${stamp}`,
      description: "Meet leading multi-specialty hospitals hiring nurses and doctors.",
      category: "JOB_FAIR",
      mode: "HYBRID",
      startDate: in12Hours.toISOString(),
      endDate: in24Hours.toISOString(),
      registrationDeadline: new Date(in12Hours.getTime() - 3600_000).toISOString(),
      location: "Kochi Convention Centre & Live Stream",
      meetingLink: "https://meet.d5connect.local/fair",
      duration: "6 Hours",
      price: 0,
      capacity: 2,
      certificateProvided: true,
      submitNow: true,
    });
    createdEventIds.push(fair.id);
    assert.equal(fair.status, "PENDING_APPROVAL");

    // Pending event cannot accept registrations or appear publicly
    await expectStatus(
      () => contentService.getPublishedEventById(fair.id),
      404,
      "Pending event hidden publicly"
    );
    await expectStatus(
      () => contentService.registerForEvent(seekers[0].id, { eventId: fair.id }),
      404,
      "Cannot register for unapproved event"
    );

    // Admin approves & publishes event
    await adminService.approveEvent(admin.id, fair.id, { isFeatured: true });

    // Paid event registration safely deferred
    const paidEv = await adminService.createEvent(admin.id, {
      title: `Paid ICU Workshop ${stamp}`,
      description: "Hands-on ventilator workshop with paid ticket.",
      organizer: "D5 Academy",
      category: "WORKSHOP",
      mode: "OFFLINE",
      status: "PUBLISHED",
      startDate: in24Hours.toISOString(),
      location: "Bengaluru",
      duration: "1 Day",
      price: 999,
      capacity: 10,
      certificateProvided: true,
    });
    createdEventIds.push(paidEv.id);
    await expectStatus(
      () => contentService.registerForEvent(seekers[0].id, { eventId: paidEv.id }),
      400,
      "Paid event checkout properly deferred"
    );

    // Atomic capacity concurrency: 5 simultaneous registrations for capacity = 2 -> exactly 2 succeed!
    const results = await Promise.allSettled(
      seekers.map((s) => contentService.registerForEvent(s.id, { eventId: fair.id }))
    );
    const succeeded = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    assert.equal(succeeded.length, 2, "Exactly 2 seats granted for capacity 2");
    assert.equal(failed.length, 3, "Remaining 3 concurrent callers rejected at capacity");

    // Duplicate registration blocked on an already registered user
    const firstWinnerIdx = results.findIndex((r) => r.status === "fulfilled");
    const winnerUser = seekers[firstWinnerIdx];
    const winnerReg = (results[firstWinnerIdx] as PromiseFulfilledResult<{ id: string }>).value;
    await expectStatus(
      () => contentService.registerForEvent(winnerUser.id, { eventId: fair.id }),
      409,
      "Duplicate event registration prevented"
    );

    // Real Admin attendance marking + certificate issuance (never fabricated!)
    const attended = await adminService.markEventRegistrationAttended(
      admin.id,
      fair.id,
      winnerReg.id
    );
    assert.equal(attended.status, "ATTENDED");
    assert.ok(attended.certificateCode?.startsWith("EVT-"));

    // Idempotent upcoming 24h reminders (remaining REGISTERED seat gets notified once)
    const rem1 = await adminService.sendUpcomingEventReminders(admin.id);
    assert.equal(rem1.remindersSent, 1, "Sent exactly 1 reminder to non-attended REGISTERED user");
    const rem2 = await adminService.sendUpcomingEventReminders(admin.id);
    assert.equal(rem2.remindersSent, 0, "Repeated reminder run is strictly idempotent");

    // Organizer Course submission -> Admin Approval -> Free Course Enrollment & Completion
    const orgCourse = await organizerEventService.createCourseSubmission(verifiedOrg.id, {
      title: `ACLS Refresher Short Course ${stamp}`,
      category: "Emergency Care",
      instructorName: "Dr. Menon",
      description: "Focused 2-week ACLS guidelines refresher for nursing staff.",
      duration: "2 Weeks",
      mode: "ONLINE",
      price: 0,
      certificateProvided: true,
      submitNow: true,
    });
    createdCourseIds.push(orgCourse.id);
    await adminService.approveCourse(admin.id, orgCourse.id);
    const enrollment = await contentService.enrollInCourse(seekers[0].id, {
      courseId: orgCourse.id,
    });
    const completed = await adminService.markCourseEnrollmentCompleted(
      admin.id,
      enrollment.id
    );
    assert.equal(completed.status, "COMPLETED");
    assert.ok(completed.certificateCode?.startsWith("CERT-"));

    // Cancel & Archive event
    await adminService.cancelEventByAdmin(admin.id, fair.id, "Rescheduled next quarter");
    const archived = await adminService.archiveEvent(admin.id, fair.id);
    assert.equal(archived.status, "ARCHIVED");

    console.log("ALL PHASE 9 & PHASE 10 TESTS PASSED!");
  } finally {
    if (createdNewsIds.length > 0) {
      await prisma.newsArticle.deleteMany({ where: { id: { in: createdNewsIds } } });
    }
    if (createdEventIds.length > 0) {
      await prisma.event.deleteMany({ where: { id: { in: createdEventIds } } });
    }
    if (createdCourseIds.length > 0) {
      await prisma.course.deleteMany({ where: { id: { in: createdCourseIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.payment.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.subscription.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdPlanIds.length > 0) {
      await prisma.membershipPlan.deleteMany({ where: { id: { in: createdPlanIds } } });
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("PHASE 9 & 10 TEST FAILED:", err);
  process.exit(1);
});


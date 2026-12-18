if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: phase6-portfolio-reviews.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { prisma } from "../src/config/database";
import { portfolioService } from "../src/services/portfolio.service";
import { reviewService } from "../src/services/review.service";
import { contentService } from "../src/services/content.service";
import { talentService } from "../src/services/talent.service";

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
      `${label}: expected ${expectedStatus}, got ${code}`
    );
    return;
  }
  assert.fail(`${label}: expected ${expectedStatus} error but succeeded`);
}

async function main() {
  const stamp = Date.now();
  const pwHash = await bcrypt.hash("StrongPass@1234", 10);
  const createdUserIds: string[] = [];
  const createdPlanIds: string[] = [];

  try {
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86400_000);

    // Membership plans
    const jsBasic = await prisma.membershipPlan.create({
      data: {
        name: `P6 Basic ${stamp}`,
        code: `p6-basic-${stamp}`,
        audience: "JOB_SEEKER",
        description: "Basic",
        price: 299,
        monthlyPrice: 299,
        yearlyPrice: 2990,
        durationMonths: 1,
        applicationLimit: 10,
        portfolioAccess: false,
        featuredProfileAccess: false,
        features: ["10 applications"],
        isActive: true,
      },
    });
    const jsStandard = await prisma.membershipPlan.create({
      data: {
        name: `P6 Standard ${stamp}`,
        code: `p6-std-${stamp}`,
        audience: "JOB_SEEKER",
        description: "Standard",
        price: 799,
        monthlyPrice: 799,
        yearlyPrice: 7990,
        durationMonths: 3,
        applicationLimit: 40,
        portfolioAccess: true,
        featuredProfileAccess: false,
        features: ["Portfolio"],
        isActive: true,
      },
    });
    const jsPremium = await prisma.membershipPlan.create({
      data: {
        name: `P6 Premium ${stamp}`,
        code: `p6-prem-${stamp}`,
        audience: "JOB_SEEKER",
        description: "Premium",
        price: 2499,
        monthlyPrice: 2499,
        yearlyPrice: 24990,
        durationMonths: 12,
        isUnlimitedApplications: true,
        portfolioAccess: true,
        featuredProfileAccess: true,
        features: ["Portfolio", "Featured Profile"],
        isActive: true,
      },
    });
    const empBiz = await prisma.membershipPlan.create({
      data: {
        name: `P6 Emp Biz ${stamp}`,
        code: `p6-emp-biz-${stamp}`,
        audience: "EMPLOYER",
        description: "Business",
        price: 4999,
        monthlyPrice: 4999,
        yearlyPrice: 49990,
        durationMonths: 3,
        jobPostLimit: 15,
        talentSearchAccess: true,
        viewApplicantsAccess: true,
        chatAccess: true,
        features: ["Talent Search"],
        isActive: true,
      },
    });
    createdPlanIds.push(jsBasic.id, jsStandard.id, jsPremium.id, empBiz.id);

    const makeSeeker = async (opts: {
      tag: string;
      name: string;
      exp: number;
      status?: "ACTIVE" | "SUSPENDED";
      verification?: "VERIFIED" | "PENDING";
      visible?: boolean;
      showContact?: boolean;
    }) =>
      prisma.user.create({
        data: {
          fullName: opts.name,
          email: `p6_${opts.tag}_${stamp}@test.local`,
          phone: "9876511111",
          passwordHash: pwHash,
          role: "JOB_SEEKER",
          status: opts.status ?? "ACTIVE",
          isVerified: (opts.verification ?? "VERIFIED") === "VERIFIED",
          emailVerified: true,
          jobSeekerProfile: {
            create: {
              designation: "Specialist Nurse",
              specialty: `Cardiology_${stamp}`,
              professionalSummary: "Cardiac ICU specialist.",
              experienceYears: opts.exp,
              city: "Kochi",
              state: "Kerala",
              country: "India",
              openToWork: true,
              visibleToEmployers: opts.visible ?? true,
              showContactDetails: opts.showContact ?? true,
              verificationStatus: opts.verification ?? "VERIFIED",
              registrations: {
                create: {
                  councilName: "KNMC",
                  registrationNumber: `REG-${opts.tag}-${stamp}`,
                  registrationDate: new Date("2019-01-01"),
                },
              },
              skills: { create: { name: "ECG" } },
            },
          },
        },
        include: { jobSeekerProfile: true },
      });

    const basicUser = await makeSeeker({ tag: "basic", name: `Basic Doc ${stamp}`, exp: 3 });
    const stdUser = await makeSeeker({ tag: "std", name: `Top Rated Std ${stamp}`, exp: 6 });
    const premUser = await makeSeeker({ tag: "prem", name: `Featured Low Prem ${stamp}`, exp: 10 });
    const unratedUser = await makeSeeker({ tag: "unrated", name: `Unrated Std ${stamp}`, exp: 8 });
    const pendingUser = await makeSeeker({ tag: "pend", name: `Unverified ${stamp}`, exp: 5, verification: "PENDING" });
    const hiddenUser = await makeSeeker({ tag: "hid", name: `Hidden ${stamp}`, exp: 5, visible: false });
    const suspendedUser = await makeSeeker({ tag: "susp", name: `Suspended ${stamp}`, exp: 5, status: "SUSPENDED" });

    const empVerified = await prisma.user.create({
      data: {
        fullName: "Verified HR",
        email: `p6_empv_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        employerProfile: {
          create: {
            organizationName: `Apollo Heart ${stamp}`,
            organizationType: "Hospital",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { employerProfile: true },
    });
    const empUnverified = await prisma.user.create({
      data: {
        fullName: "Pending HR",
        email: `p6_empu_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: false,
        employerProfile: {
          create: {
            organizationName: `Pending Clinic ${stamp}`,
            organizationType: "Clinic",
            verificationStatus: "PENDING",
          },
        },
      },
      include: { employerProfile: true },
    });
    const adminUser = await prisma.user.create({
      data: {
        fullName: "P6 Admin",
        email: `p6_admin_${stamp}@test.local`,
        passwordHash: pwHash,
        role: "ADMIN",
        status: "ACTIVE",
        isVerified: true,
        adminProfile: { create: { designation: "Admin" } },
      },
    });

    createdUserIds.push(
      basicUser.id,
      stdUser.id,
      premUser.id,
      unratedUser.id,
      pendingUser.id,
      hiddenUser.id,
      suspendedUser.id,
      empVerified.id,
      empUnverified.id,
      adminUser.id
    );

    // Connect two professionals so connectionCount >= 1 on stdUser
    await prisma.professionalConnection.create({
      data: {
        requesterId: stdUser.jobSeekerProfile!.id,
        recipientId: premUser.jobSeekerProfile!.id,
        status: "ACCEPTED",
      },
    });

    // Activate subscriptions
    const subscribe = async (
      userId: string,
      plan: typeof jsBasic | typeof empBiz,
      extra?: { portfolio?: boolean; featured?: boolean; talent?: boolean }
    ) => {
      const sub = await prisma.subscription.create({
        data: {
          userId,
          planId: plan.id,
          status: "ACTIVE",
          billingCycle: "1_MONTH",
          pricePaid: plan.price,
          startsAt: now,
          endsAt: nextMonth,
          planNameSnapshot: plan.name,
          planCodeSnapshot: plan.code,
          durationMonthsSnapshot: plan.durationMonths,
          portfolioAccessSnapshot: extra?.portfolio ?? false,
          featuredProfileAccessSnapshot: extra?.featured ?? false,
          talentSearchAccessSnapshot: extra?.talent ?? false,
        },
      });
      await prisma.payment.create({
        data: {
          userId,
          subscriptionId: sub.id,
          provider: "RAZORPAY",
          transactionRef: `TXN_P6_${userId.slice(0, 8)}_${stamp}`,
          invoiceNumber: `INV_P6_${userId.slice(0, 8)}_${stamp}`,
          amount: plan.price,
          status: "CONFIRMED",
          isTestPayment: false,
          paidAt: now,
        },
      });
    };

    await subscribe(basicUser.id, jsBasic, { portfolio: false, featured: false });
    await subscribe(stdUser.id, jsStandard, { portfolio: true, featured: false });
    await subscribe(premUser.id, jsPremium, { portfolio: true, featured: true });
    await subscribe(unratedUser.id, jsStandard, { portfolio: true, featured: false });
    await subscribe(pendingUser.id, jsStandard, { portfolio: true, featured: false });
    await subscribe(hiddenUser.id, jsStandard, { portfolio: true, featured: false });
    await subscribe(suspendedUser.id, jsStandard, { portfolio: true, featured: false });
    await subscribe(empVerified.id, empBiz, { talent: true });

    // ---------------------------------------------------------
    // 1. Portfolio CRUD & Membership Restrictions
    // ---------------------------------------------------------
    await expectStatus(
      () =>
        portfolioService.createPortfolioItem(basicUser.id, {
          title: "Case Study",
          description: "Basic user should not create portfolio items.",
        }),
      403,
      "Basic plan cannot create portfolio items"
    );
    await expectStatus(
      () => portfolioService.setPublishStatus(basicUser.id, { publish: true }),
      403,
      "Basic plan cannot publish portfolio"
    );

    const pItem = await portfolioService.createPortfolioItem(stdUser.id, {
      title: "Cardiac ICU Protocol Optimization",
      category: "Clinical Case Study",
      description: "Reduced post-op arrhythmia response time across 18 beds.",
      url: "https://example.org/icu-protocol",
    });
    await portfolioService.updatePortfolioItem(stdUser.id, pItem.id, {
      title: "Cardiac ICU Rapid Response Protocol",
    });
    await expectStatus(
      () =>
        portfolioService.updatePortfolioItem(premUser.id, pItem.id, {
          title: "Hijack attempt",
        }),
      404,
      "Cross-user portfolio item edit blocked"
    );

    const stdPortfolio = await portfolioService.getMyPortfolio(stdUser.id);
    assert.equal(stdPortfolio.entitlements.canPublishPortfolio, true);
    assert.equal(stdPortfolio.entitlements.isFeaturedEligible, false);
    assert.equal(stdPortfolio.connectionCount, 1);

    const premPortfolio = await portfolioService.getMyPortfolio(premUser.id);
    assert.equal(premPortfolio.entitlements.isFeaturedEligible, true);

    // ---------------------------------------------------------
    // 2. Authorized Reviews, Eligibility & Privacy
    // ---------------------------------------------------------
    const empJob = await prisma.job.create({
      data: {
        employerId: empVerified.employerProfile!.id,
        title: `Cardiology Nurse ${stamp}`,
        specialty: `Cardiology_${stamp}`,
        description: "Cardiology ICU role",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        status: "PUBLISHED",
        publishedAt: now,
      },
    });
    // Create SELECTED hiring relationship for stdUser & premUser (NOT unratedUser!)
    await prisma.jobApplication.createMany({
      data: [
        {
          jobId: empJob.id,
          jobSeekerId: stdUser.jobSeekerProfile!.id,
          status: "SELECTED",
        },
        {
          jobId: empJob.id,
          jobSeekerId: premUser.jobSeekerProfile!.id,
          status: "SELECTED",
        },
        {
          jobId: empJob.id,
          jobSeekerId: unratedUser.jobSeekerProfile!.id,
          status: "SUBMITTED",
        },
      ],
    });

    await expectStatus(
      () =>
        reviewService.createEmployerReview(empUnverified.id, {
          jobSeekerId: stdUser.jobSeekerProfile!.id,
          rating: 5,
        }),
      403,
      "Unverified employer cannot submit reviews"
    );
    await expectStatus(
      () =>
        reviewService.createEmployerReview(empVerified.id, {
          jobSeekerId: unratedUser.jobSeekerProfile!.id,
          rating: 5,
        }),
      403,
      "Employer without SELECTED hire cannot review candidate"
    );
    await expectStatus(
      () =>
        reviewService.createEmployerReview(stdUser.id, {
          jobSeekerId: stdUser.jobSeekerProfile!.id,
          rating: 5,
        }),
      403,
      "Non-employer / self review blocked"
    );

    // Rate Standard candidate 5 stars, Premium featured candidate 3 stars
    const rev5 = await reviewService.createEmployerReview(empVerified.id, {
      jobSeekerId: stdUser.jobSeekerProfile!.id,
      rating: 5,
      comment: "Outstanding cardiac ICU leadership.",
    });
    await expectStatus(
      () =>
        reviewService.createEmployerReview(empVerified.id, {
          jobSeekerId: stdUser.jobSeekerProfile!.id,
          rating: 4,
        }),
      409,
      "Duplicate review rejected"
    );
    await reviewService.createEmployerReview(empVerified.id, {
      jobSeekerId: premUser.jobSeekerProfile!.id,
      rating: 3,
      comment: "Adequate bedside support.",
    });

    // ---------------------------------------------------------
    // 3. Public Directory, Fairness Sort & Privacy
    // ---------------------------------------------------------
    const dirRes = await contentService.listPublicProfessionals({
      specialty: `Cardiology_${stamp}`,
      sort: "HIGHEST_RATED",
    });
    const dirIds = dirRes.items.map((i) => i.id);
    assert(!dirIds.includes(basicUser.jobSeekerProfile!.id), "Basic plan excluded from directory");
    assert(!dirIds.includes(pendingUser.jobSeekerProfile!.id), "Unverified excluded from directory");
    assert(!dirIds.includes(hiddenUser.jobSeekerProfile!.id), "Hidden excluded from directory");
    assert(!dirIds.includes(suspendedUser.jobSeekerProfile!.id), "Suspended excluded from directory");

    // Standard 5★ must rank strictly BEFORE Featured Premium 3★ under HIGHEST_RATED!
    assert.equal(dirRes.items[0].id, stdUser.jobSeekerProfile!.id);
    assert.equal(dirRes.items[0].rating, 5);
    assert.equal(dirRes.items[0].isFeatured, false);
    assert.equal(dirRes.items[1].id, premUser.jobSeekerProfile!.id);
    assert.equal(dirRes.items[1].rating, 3);
    assert.equal(dirRes.items[1].isFeatured, true);
    const unratedEntry = dirRes.items.find(
      (i) => i.id === unratedUser.jobSeekerProfile!.id
    );
    assert(unratedEntry && unratedEntry.rating === 0 && unratedEntry.reviewCount === 0);

    // Public profile detail: check fields & zero email/phone leak!
    const publicDetail = (await contentService.getPublicProfessionalById(
      stdUser.jobSeekerProfile!.id
    )) as Record<string, unknown>;
    assert.equal(publicDetail.rating, 5);
    assert.equal(publicDetail.reviewCount, 1);
    assert.equal(publicDetail.connectionCount, 1);
    assert.equal(publicDetail.email, undefined, "Public portfolio must never expose email");
    assert.equal(publicDetail.phone, undefined, "Public portfolio must never expose phone");

    // ---------------------------------------------------------
    // 4. Phase 5 Talent Search 4★+ Rating Filter + Saved Search
    // ---------------------------------------------------------
    const talentFourPlus = await talentService.searchTalent(empVerified.id, {
      specialty: `Cardiology_${stamp}`,
      minRating: 4,
    });
    assert.equal(talentFourPlus.ratingFilterSupported, true);
    assert.equal(talentFourPlus.total, 1);
    assert.equal(talentFourPlus.items[0].id, stdUser.jobSeekerProfile!.id);
    assert.equal(talentFourPlus.items[0].rating, 5);

    const saved4Star = await talentService.createSavedSearch(empVerified.id, {
      name: "Top Cardiac 4+",
      criteria: {
        specialty: `Cardiology_${stamp}`,
        minRating: 4,
      },
    });
    const exec4Star = await talentService.executeSavedSearch(
      empVerified.id,
      saved4Star.id,
      {}
    );
    assert.equal(exec4Star.total, 1);

    // ---------------------------------------------------------
    // 5. Report Review + Admin Moderation
    // ---------------------------------------------------------
    const rep = await reviewService.reportReview(unratedUser.id, rev5.id, {
      reason: "SPAM",
      description: "Test report check",
    });
    assert.equal(rep.status, "OPEN");
    await expectStatus(
      () =>
        reviewService.reportReview(unratedUser.id, rev5.id, {
          reason: "SPAM",
        }),
      409,
      "Duplicate review report blocked"
    );

    await expectStatus(
      () =>
        reviewService.moderateReviewByAdmin(adminUser.id, rev5.id, {
          status: "HIDDEN",
        }),
      400,
      "Moderation hide requires reason"
    );

    await reviewService.moderateReviewByAdmin(adminUser.id, rev5.id, {
      status: "HIDDEN",
      moderationReason: "Temporarily hidden pending verification audit",
    });

    // After hiding rev5, stdUser has 0 published reviews and falls out of 4★+ filter!
    const afterHide = await talentService.searchTalent(empVerified.id, {
      specialty: `Cardiology_${stamp}`,
      minRating: 4,
    });
    assert.equal(afterHide.total, 0);

    // Restore review
    await reviewService.moderateReviewByAdmin(adminUser.id, rev5.id, {
      status: "PUBLISHED",
    });
    const afterRestore = await talentService.searchTalent(empVerified.id, {
      specialty: `Cardiology_${stamp}`,
      minRating: 4,
    });
    assert.equal(afterRestore.total, 1);

    // Clean portfolio item delete
    await portfolioService.deletePortfolioItem(stdUser.id, pItem.id);

    console.log(
      "PHASE6_PORTFOLIO_REVIEWS_VERIFIED: Portfolio CRUD/tiers, verified-hire reviews, reporting/moderation, top-rated fairness sort, public privacy, and Talent Search 4★+ filter passed."
    );
  } finally {
    if (createdUserIds.length) {
      await prisma.professionalConnection
        .deleteMany({
          where: {
            OR: [
              { requester: { userId: { in: createdUserIds } } },
              { recipient: { userId: { in: createdUserIds } } },
            ],
          },
        })
        .catch(() => {});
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
      await prisma.auditLog
        .deleteMany({ where: { actorUserId: { in: createdUserIds } } })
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
  console.error("PHASE6_TEST_FAILED:", err);
  process.exit(1);
});


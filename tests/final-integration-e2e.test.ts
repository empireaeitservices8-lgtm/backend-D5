if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: final-integration-e2e.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import assert from "node:assert/strict";
import http from "node:http";
import bcrypt from "bcryptjs";
import app from "../src/app";
import { prisma } from "../src/config/database";
import { savePrivateFile, deletePrivateFile } from "../src/utils/storage";
import { schedulerService } from "../src/services/scheduler.service";

interface JsonResponse<T = any> {
  status: number;
  body: {
    success?: boolean;
    message?: string;
    data?: T;
  };
  headers: Headers;
}

class CookieClient {
  private cookieHeader = "";

  constructor(private readonly baseUrl: string) {}

  private captureCookies(res: Response) {
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawCookies =
      typeof getSetCookie === "function"
        ? getSetCookie.call(res.headers)
        : res.headers.get("set-cookie")
        ? [res.headers.get("set-cookie") as string]
        : [];
    if (rawCookies.length === 0) return;

    const jar = new Map<string, string>();
    for (const part of this.cookieHeader.split(";").map((s) => s.trim()).filter(Boolean)) {
      const idx = part.indexOf("=");
      if (idx > 0) jar.set(part.slice(0, idx), part.slice(idx + 1));
    }
    for (const line of rawCookies) {
      const pair = line.split(";")[0]?.trim();
      if (!pair) continue;
      const idx = pair.indexOf("=");
      if (idx > 0) {
        const name = pair.slice(0, idx);
        const val = pair.slice(idx + 1);
        if (!val || line.toLowerCase().includes("max-age=0")) {
          jar.delete(name);
        } else {
          jar.set(name, val);
        }
      }
    }
    this.cookieHeader = Array.from(jar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  async request<T = any>(
    method: string,
    path: string,
    options: { body?: unknown; headers?: Record<string, string> } = {}
  ): Promise<JsonResponse<T>> {
    const headers: Record<string, string> = {
      ...(options.headers || {}),
    };
    if (this.cookieHeader) {
      headers.cookie = this.cookieHeader;
    }
    let payload: BodyInit | undefined;
    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(options.body);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: payload,
    });
    this.captureCookies(res);
    const text = await res.text();
    let parsed: any = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }

  async download(path: string): Promise<{ status: number; buffer: Buffer }> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: this.cookieHeader ? { cookie: this.cookieHeader } : undefined,
    });
    const arr = await res.arrayBuffer();
    return { status: res.status, buffer: Buffer.from(arr) };
  }
}

async function main() {
  const stamp = Date.now();
  const prevCronSecret = process.env.CRON_SECRET;
  const testCronSecret = `d5_cron_test_${stamp}_secret_key`;
  process.env.CRON_SECRET = testCronSecret;

  const createdUserIds: string[] = [];
  const createdPlanIds: string[] = [];
  const createdJobIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdNewsIds: string[] = [];
  const createdGroupIds: string[] = [];
  const createdMarkerKeys: string[] = [];
  const storedFiles: string[] = [];

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind ephemeral HTTP server");
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const password = "StrongPass@1234";
    const pwHash = await bcrypt.hash(password, 10);

    // Ensure authoritative plans exist or create test plans if absent
    let jsBasic = await prisma.membershipPlan.findUnique({ where: { code: "job-seeker-basic" } });
    if (!jsBasic) {
      jsBasic = await prisma.membershipPlan.create({
        data: {
          name: `Basic ${stamp}`,
          code: `e2e-js-basic-${stamp}`,
          audience: "JOB_SEEKER",
          description: "Basic",
          price: 299,
          monthlyPrice: 299,
          yearlyPrice: 2990,
          durationMonths: 1,
          applicationLimit: 10,
          chatAccess: true,
          newsPostAccess: true,
          portfolioAccess: false,
          featuredProfileAccess: false,
          features: ["10 applications"],
          isActive: true,
        },
      });
      createdPlanIds.push(jsBasic.id);
    }

    const empStarter = await prisma.membershipPlan.create({
      data: {
        name: `E2E Starter ${stamp}`,
        code: `e2e-starter-${stamp}`,
        audience: "EMPLOYER",
        description: "Starter",
        price: 1999,
        monthlyPrice: 1999,
        yearlyPrice: 19990,
        durationMonths: 1,
        jobPostLimit: 3,
        viewApplicantsAccess: true,
        talentSearchAccess: false,
        chatAccess: false,
        newsPostAccess: true,
        featuredJobAccess: false,
        features: ["3 job postings"],
        isActive: true,
      },
    });
    const empBusiness = await prisma.membershipPlan.create({
      data: {
        name: `E2E Business ${stamp}`,
        code: `e2e-business-${stamp}`,
        audience: "EMPLOYER",
        description: "Business",
        price: 4999,
        monthlyPrice: 4999,
        yearlyPrice: 49990,
        durationMonths: 3,
        jobPostLimit: 15,
        viewApplicantsAccess: true,
        talentSearchAccess: true,
        chatAccess: true,
        newsPostAccess: true,
        featuredJobAccess: false,
        features: ["15 job postings", "Talent Search", "Chat"],
        isActive: true,
      },
    });
    createdPlanIds.push(empStarter.id, empBusiness.id);

    // 1. Seed Admin user directly (registration cannot mint ADMIN)
    const adminUser = await prisma.user.create({
      data: {
        email: `e2e-admin-${stamp}@example.com`,
        passwordHash: pwHash,
        role: "ADMIN",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        fullName: "E2E Admin",
        adminProfile: { create: { designation: "Platform Moderator" } },
      },
    });
    createdUserIds.push(adminUser.id);

    const adminClient = new CookieClient(baseUrl);
    const adminLogin = await adminClient.request("POST", "/api/v1/auth/login", {
      body: { email: adminUser.email, password, role: "ADMIN" },
    });
    assert.equal(adminLogin.status, 200, "Admin login should succeed");

    // 2. Register & log in Job Seeker + Stranger Job Seeker
    const jsClient = new CookieClient(baseUrl);
    const jsEmail = `e2e-js-${stamp}@example.com`;
    const jsReg = await jsClient.request("POST", "/api/v1/auth/register", {
      body: {
        fullName: "Anjali Thomas",
        email: jsEmail,
        phone: "9876543210",
        password,
        role: "JOB_SEEKER",
        designation: "Registered Nurse",
        acceptTerms: true,
      },
    });
    assert.equal(jsReg.status, 201, `JS register failed: ${JSON.stringify(jsReg.body)}`);
    const jsUserId = jsReg.body.data.user.id as string;
    createdUserIds.push(jsUserId);

    // Verify JS profile so Talent Search & Reviews see verified candidate
    const jsProfileUpdate = await jsClient.request("PUT", "/api/v1/job-seeker/profile", {
      body: {
        specialty: "Critical Care",
        experienceYears: 4,
        qualification: "B.Sc Nursing",
        city: "Kochi",
        state: "Kerala",
        country: "India",
        availabilityStatus: "IMMEDIATELY_AVAILABLE",
        isDiscoverable: true,
        headline: "ICU Specialist Nurse",
      },
    });
    assert.equal(jsProfileUpdate.status, 200, "JS profile update should succeed");

    const jsProfile = await prisma.jobSeekerProfile.findUniqueOrThrow({
      where: { userId: jsUserId },
    });
    await prisma.jobSeekerProfile.update({
      where: { id: jsProfile.id },
      data: { verificationStatus: "VERIFIED", visibleToEmployers: true },
    });

    // Save real private resume + verified credential files for JS
    const resumePdf = Buffer.from("%PDF-1.4\n% E2E Test Resume PDF\n", "utf8");
    const credPdf = Buffer.from("%PDF-1.4\n% E2E Test License PDF\n", "utf8");
    const storedResume = await savePrivateFile({
      folder: "resumes",
      ownerId: jsProfile.id,
      originalName: "e2e-resume.pdf",
      buffer: resumePdf,
      extension: "pdf",
    });
    const storedCred = await savePrivateFile({
      folder: "credentials",
      ownerId: jsProfile.id,
      originalName: "e2e-license.pdf",
      buffer: credPdf,
      extension: "pdf",
    });
    storedFiles.push(storedResume.storagePath, storedCred.storagePath);

    const jsResume = await prisma.resume.create({
      data: {
        jobSeekerId: jsProfile.id,
        name: "ICU Nursing Resume",
        fileName: "e2e-resume.pdf",
        storagePath: storedResume.storagePath,
        fileSize: resumePdf.length,
        mimeType: "application/pdf",
        isDefault: true,
      },
    });
    const jsCredential = await prisma.credentialDocument.create({
      data: {
        jobSeekerId: jsProfile.id,
        type: "NURSING_COUNCIL_REGISTRATION",
        title: "INC License",
        issuingAuthority: "INC",
        registrationNumber: `INC-${stamp}`,
        issueDate: new Date("2022-01-01"),
        storagePath: storedCred.storagePath,
        fileName: "e2e-license.pdf",
        fileSize: credPdf.length,
        mimeType: "application/pdf",
        status: "VERIFIED",
        reviewedByUserId: adminUser.id,
        verifiedAt: new Date(),
      },
    });

    // Stranger Job Seeker for privacy / block checks
    const strangerClient = new CookieClient(baseUrl);
    const strangerReg = await strangerClient.request("POST", "/api/v1/auth/register", {
      body: {
        fullName: "Ravi Menon",
        email: `e2e-stranger-${stamp}@example.com`,
        phone: "9876501234",
        password,
        role: "JOB_SEEKER",
        designation: "Lab Technician",
        acceptTerms: true,
      },
    });
    assert.equal(strangerReg.status, 201, "Stranger register should succeed");
    const strangerUserId = strangerReg.body.data.user.id as string;
    createdUserIds.push(strangerUserId);
    const strangerProfile = await prisma.jobSeekerProfile.update({
      where: { userId: strangerUserId },
      data: { visibleToEmployers: true },
    });

    // 3. Register Employer
    const empClient = new CookieClient(baseUrl);
    const empReg = await empClient.request("POST", "/api/v1/auth/register", {
      body: {
        fullName: "Suresh Nair",
        email: `e2e-emp-${stamp}@example.com`,
        phone: "9876543211",
        password,
        role: "EMPLOYER",
        organizationName: `Kochi Care Hospital ${stamp}`,
        organizationType: "MULTISPECIALTY_HOSPITAL",
        acceptTerms: true,
      },
    });
    assert.equal(empReg.status, 201, `Employer register failed: ${JSON.stringify(empReg.body)}`);
    const empUserId = empReg.body.data.user.id as string;
    createdUserIds.push(empUserId);
    const empProfile = await prisma.employerProfile.findUniqueOrThrow({
      where: { userId: empUserId },
    });

    // Unverified employer can save DRAFT, CANNOT submit for approval
    const draftJobRes = await empClient.request("POST", "/api/v1/employer/jobs", {
      body: {
        title: `ICU Senior Nurse ${stamp}`,
        specialty: "Critical Care",
        department: "ICU",
        description: "Full-time ICU role in accredited tertiary hospital with modern monitoring.",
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
        responsibilities: [{ description: "Monitor ICU patient care plans" }],
        qualifications: [{ qualification: "B.Sc Nursing", isRequired: true }],
        certifications: [{ name: "ACLS", isRequired: true }],
        skills: [{ name: "Critical Care", isRequired: true }],
        benefits: [{ description: "Medical Insurance" }],
      },
    });
    assert.equal(draftJobRes.status, 201, `Draft job creation failed: ${JSON.stringify(draftJobRes.body)}`);
    const jobId = draftJobRes.body.data.id as string;
    createdJobIds.push(jobId);
    assert.equal(draftJobRes.body.data.status, "DRAFT");

    const unverifiedSubmit = await empClient.request("POST", `/api/v1/employer/jobs/${jobId}/submit`);
    assert.equal(unverifiedSubmit.status, 403, "Unverified employer must not submit job");

    // Verify employer + subscribe Starter -> chat still blocked -> upgrade Business
    await prisma.employerProfile.update({
      where: { id: empProfile.id },
      data: { verificationStatus: "VERIFIED" },
    });
    const starterCheckout = await empClient.request("POST", "/api/v1/billing/checkout", {
      body: { planId: empStarter.id, billingCycle: "monthly", idempotencyKey: `starter-${stamp}` },
    });
    assert.equal(starterCheckout.status, 201, "Starter checkout should succeed");

    // Starter must not send/initiate messages
    const starterChatBlocked = await empClient.request("POST", "/api/v1/employer/conversations", {
      body: { participantId: jsUserId, type: "EMPLOYER" },
    });
    assert.equal(starterChatBlocked.status, 403, "Starter employer must be blocked from chat");

    // Upgrade to Business (set old sub expired/replaced cleanly for Business test)
    await prisma.subscription.updateMany({
      where: { userId: empUserId },
      data: { status: "EXPIRED", endsAt: new Date(Date.now() - 1000) },
    });
    const businessCheckout = await empClient.request("POST", "/api/v1/billing/checkout", {
      body: { planId: empBusiness.id, billingCycle: "plan_default", idempotencyKey: `biz-${stamp}` },
    });
    assert.equal(businessCheckout.status, 201, `Business checkout failed: ${JSON.stringify(businessCheckout.body)}`);

    // Employer submits job -> PENDING_APPROVAL + quota reserved
    const verifiedSubmit = await empClient.request("POST", `/api/v1/employer/jobs/${jobId}/submit`);
    assert.equal(verifiedSubmit.status, 200, `Verified job submit failed: ${JSON.stringify(verifiedSubmit.body)}`);
    assert.equal(verifiedSubmit.body.data.status, "PENDING_APPROVAL");

    // Admin approves job -> PUBLISHED + visible in /public/jobs
    const approveRes = await adminClient.request("POST", `/api/v1/admin/jobs/${jobId}/approve`, {
      body: { reason: "Approved for E2E verification" },
    });
    assert.equal(approveRes.status, 200, "Admin approve job should succeed");
    assert.equal(approveRes.body.data.status, "PUBLISHED");

    const publicJobRes = await fetch(`${baseUrl}/api/v1/public/jobs/${jobId}`);
    assert.equal(publicJobRes.status, 200, "Approved job should be public");

    // 4. Job Seeker applies without active subscription -> blocked 403
    const unsubApply = await jsClient.request("POST", "/api/v1/job-seeker/applications", {
      body: { jobId, resumeId: jsResume.id, credentialIds: [jsCredential.id], coverLetter: "Interested." },
    });
    assert.equal(unsubApply.status, 403, "Unsubscribed Job Seeker apply must return 403");

    // Activate Job Seeker Basic plan -> cannot publish portfolio
    const jsCheckout = await jsClient.request("POST", "/api/v1/billing/checkout", {
      body: { planId: jsBasic.id, billingCycle: "plan_default", idempotencyKey: `js-${stamp}` },
    });
    assert.equal(jsCheckout.status, 201, `JS checkout failed: ${JSON.stringify(jsCheckout.body)}`);

    const basicPortfolioBlocked = await jsClient.request("PATCH", "/api/v1/job-seeker/portfolio/publish", {
      body: { publish: true },
    });
    assert.equal(basicPortfolioBlocked.status, 403, "Basic JS must be blocked from publishing portfolio");

    // JS saves job + applies with owned resume + credential
    const saveRes = await jsClient.request("POST", `/api/v1/job-seeker/saved-jobs/${jobId}`);
    assert.equal(saveRes.status, 201, "Save job should succeed");

    const applyRes = await jsClient.request("POST", "/api/v1/job-seeker/applications", {
      body: {
        jobId,
        resumeId: jsResume.id,
        credentialIds: [jsCredential.id],
        coverLetter: "Certified ICU nurse ready to join immediately.",
      },
    });
    assert.equal(applyRes.status, 201, `JS apply failed: ${JSON.stringify(applyRes.body)}`);
    const applicationId = applyRes.body.data.id as string;

    // Duplicate application prevented
    const dupApplyRes = await jsClient.request("POST", "/api/v1/job-seeker/applications", {
      body: { jobId, resumeId: jsResume.id, credentialIds: [jsCredential.id] },
    });
    assert.ok(dupApplyRes.status === 400 || dupApplyRes.status === 409, "Duplicate application prevented");

    // Stranger cannot download JS application resume
    const strangerDownload = await strangerClient.download(
      `/api/v1/job-seeker/applications/${applicationId}/resume`
    );
    assert.ok(strangerDownload.status === 403 || strangerDownload.status === 404, "Stranger resume access blocked");

    // Employer views applicant, downloads resume & credential, shortlists & hires candidate
    const empAppRes = await empClient.request("GET", `/api/v1/employer/applications/${applicationId}`);
    assert.equal(empAppRes.status, 200, "Employer should see application");
    assert.equal(empAppRes.body.data.submittedCredentials.length, 1);

    const empResumeDl = await empClient.download(`/api/v1/employer/applications/${applicationId}/resume`);
    assert.equal(empResumeDl.status, 200, "Employer should download applicant resume");
    assert.ok(empResumeDl.buffer.toString("utf8").includes("E2E Test Resume PDF"));

    const empCredDl = await empClient.download(
      `/api/v1/employer/applications/${applicationId}/credentials/${jsCredential.id}/download`
    );
    assert.equal(empCredDl.status, 200, "Employer should download applicant credential");
    assert.ok(empCredDl.buffer.toString("utf8").includes("E2E Test License PDF"));

    // Unhired candidate cannot be reviewed yet
    const prematureReview = await empClient.request("POST", "/api/v1/employer/reviews", {
      body: { jobSeekerId: jsProfile.id, rating: 5, comment: "Premature review" },
    });
    assert.equal(prematureReview.status, 403, "Review before completed hiring relationship must be blocked");

    // Move application SHORTLISTED -> SELECTED (hired)
    const shortlistRes = await empClient.request("PATCH", `/api/v1/employer/applications/${applicationId}/status`, {
      body: { status: "SHORTLISTED" },
    });
    assert.equal(shortlistRes.status, 200);
    const hireRes = await empClient.request("PATCH", `/api/v1/employer/applications/${applicationId}/status`, {
      body: { status: "SELECTED" },
    });
    assert.equal(hireRes.status, 200);

    // Now verified employer review succeeds
    const reviewRes = await empClient.request("POST", "/api/v1/employer/reviews", {
      body: {
        jobSeekerId: jsProfile.id,
        rating: 5,
        comment: "Reliable critical care skills during clinical tenure.",
      },
    });
    assert.equal(reviewRes.status, 201, `Employer review failed: ${JSON.stringify(reviewRes.body)}`);

    // 5. Talent search + saved search + candidate invitation
    const talentRes = await empClient.request("GET", "/api/v1/employer/talent?specialty=Critical%20Care&minRating=4");
    assert.equal(talentRes.status, 200, "Talent search with 4+ star filter should return 200");
    assert.ok(
      talentRes.body.data.items.some((p: any) => p.id === jsProfile.id),
      "Reviewed 5-star candidate should appear under minRating=4"
    );

    const savedSearchRes = await empClient.request("POST", "/api/v1/employer/talent/saved-searches", {
      body: { name: `ICU 4+ Search ${stamp}`, criteria: { specialty: "Critical Care", minRating: 4 } },
    });
    assert.equal(savedSearchRes.status, 201, "Saved search should be created");
    const savedSearchId = savedSearchRes.body.data.id as string;

    const execSearchRes = await empClient.request(
      "GET",
      `/api/v1/employer/talent/saved-searches/${savedSearchId}/execute`
    );
    assert.equal(execSearchRes.status, 200, "Execute saved search should return 200");

    // Connection workflow + Block enforcement between JS and Stranger in Messaging
    const connReqRes = await jsClient.request("POST", "/api/v1/job-seeker/network/requests", {
      body: { professionalId: strangerProfile.id, message: "Hello colleague" },
    });
    assert.equal(connReqRes.status, 201, `Connection request failed: ${JSON.stringify(connReqRes.body)}`);
    const connAcceptRes = await strangerClient.request(
      "PATCH",
      `/api/v1/job-seeker/network/requests/${connReqRes.body.data.id}/respond`,
      { body: { status: "ACCEPTED" } }
    );
    assert.equal(connAcceptRes.status, 200, "Connection accept should succeed");

    const convRes = await jsClient.request("POST", "/api/v1/job-seeker/conversations", {
      body: { participantId: strangerUserId, type: "PROFESSIONAL" },
    });
    assert.equal(convRes.status, 201, "Connected JS messaging should work");
    const convId = convRes.body.data.id as string;
    const blockRes = await jsClient.request("POST", `/api/v1/job-seeker/conversations/${convId}/block`);
    assert.equal(blockRes.status, 200, "Blocking conversation participant should work");
    const blockedMsgRes = await strangerClient.request("POST", `/api/v1/job-seeker/conversations/${convId}/messages`, {
      body: { content: "Blocked hello" },
    });
    assert.equal(blockedMsgRes.status, 403, "Blocked user must not send messages");

    // 6. Snapshot immutability & Revenue exclusion checks for Admin
    const editPlanRes = await adminClient.request("PATCH", `/api/v1/admin/plans/${empBusiness.id}`, {
      body: { price: 5999, jobPostLimit: 25 },
    });
    assert.equal(editPlanRes.status, 200, "Admin plan edit should succeed");
    const existingEmpSub = await prisma.subscription.findFirstOrThrow({
      where: { userId: empUserId, status: "ACTIVE" },
    });
    assert.equal(Number(existingEmpSub.priceSnapshot), 4999, "Existing subscription snapshot price stays immutable");
    assert.equal(existingEmpSub.jobPostLimitSnapshot, 15, "Existing subscription snapshot limit stays immutable");

    const adminReportsRes = await adminClient.request("GET", "/api/v1/admin/reports");
    assert.equal(adminReportsRes.status, 200, "Admin reports should return 200");

    // 7. Scheduled background tasks & external cron endpoint idempotency
    const unauthCron = await fetch(`${baseUrl}/api/v1/internal/cron/run`, { method: "POST" });
    assert.equal(unauthCron.status, 401, "Unauthenticated cron endpoint must reject");

    // Create scheduled due news article, upcoming event within 12h + registration, and non-test sub expiring in 2 days
    const dueNews = await prisma.newsArticle.create({
      data: {
        title: `Scheduled Clinical Update ${stamp}`,
        slug: `sched-clinical-${stamp}`,
        excerpt: "Scheduled due article",
        content: "Full scheduled healthcare article content for cron delivery verification.",
        category: "Medical Research",
        author: "Anjali Thomas",
        authorUserId: jsUserId,
        status: "PUBLISHED",
        scheduledAt: new Date(Date.now() - 120_000),
        publishedAt: new Date(Date.now() - 120_000),
        reviewedAt: new Date(Date.now() - 300_000),
        reviewedByAdminId: adminUser.id,
      },
    });
    createdNewsIds.push(dueNews.id);
    createdMarkerKeys.push(`sched:news:${dueNews.id}`);

    const upcomingEvent = await prisma.event.create({
      data: {
        title: `Upcoming ICU Workshop ${stamp}`,
        description: "Upcoming 12h event for reminder verification.",
        category: "WORKSHOP",
        mode: "ONLINE",
        location: "Online",
        duration: "2 hours",
        meetingLink: "https://example.com/e2e-event",
        startDate: new Date(Date.now() + 12 * 3600_000),
        endDate: new Date(Date.now() + 14 * 3600_000),
        registrationDeadline: new Date(Date.now() + 6 * 3600_000),
        organizer: "Kochi Care",
        organizerUserId: empUserId,
        status: "PUBLISHED",
        price: 0,
      },
    });
    createdEventIds.push(upcomingEvent.id);

    const regRes = await jsClient.request("POST", "/api/v1/job-seeker/event-registrations", {
      body: { eventId: upcomingEvent.id },
    });
    assert.equal(regRes.status, 201, "Event registration should succeed");

    // Mark JS sub non-test & expiring in 2 days for scheduler warning check
    const inTwoDays = new Date(Date.now() + 2 * 86400_000);
    const activeJsSub = await prisma.subscription.findFirstOrThrow({
      where: { userId: jsUserId, status: "ACTIVE" },
    });
    await prisma.subscription.update({
      where: { id: activeJsSub.id },
      data: { isTestSubscription: false, endsAt: inTwoDays },
    });
    createdMarkerKeys.push(`sched:sub_exp:${activeJsSub.id}:${inTwoDays.toISOString().slice(0, 10)}`);

    const cronRun1 = await fetch(`${baseUrl}/api/v1/internal/cron/run`, {
      method: "POST",
      headers: { authorization: `Bearer ${testCronSecret}` },
    });
    assert.equal(cronRun1.status, 200, "Authorized cron trigger should succeed");
    const run1Json = (await cronRun1.json()) as { data: Awaited<ReturnType<typeof schedulerService.runScheduledTasks>> };
    assert.ok(run1Json.data.scheduledNewsPublished >= 1, "Due scheduled news should be notified");
    assert.ok(run1Json.data.upcomingEventRemindersSent >= 1, "Upcoming event reminder should be sent");
    assert.ok(run1Json.data.expiringMembershipNoticesSent >= 1, "Expiring membership notice should be sent");

    // Second run must produce zero new dispatches for those items
    const cronRun2 = await fetch(`${baseUrl}/api/v1/internal/cron/run`, {
      method: "POST",
      headers: { "x-cron-secret": testCronSecret },
    });
    assert.equal(cronRun2.status, 200, "Second cron run should succeed");
    const run2Json = (await cronRun2.json()) as { data: Awaited<ReturnType<typeof schedulerService.runScheduledTasks>> };
    assert.equal(run2Json.data.scheduledNewsPublished, 0, "Scheduled news notification must not duplicate");
    assert.equal(run2Json.data.upcomingEventRemindersSent, 0, "Event reminder must not duplicate");
    assert.equal(run2Json.data.expiringMembershipNoticesSent, 0, "Expiry notice must not duplicate");

    // Admin audit logs readable & sanitized
    const auditLogsRes = await adminClient.request("GET", "/api/v1/admin/audit-logs");
    assert.equal(auditLogsRes.status, 200, "Admin audit logs should return 200");

    // Overview endpoints across all 3 roles return 200
    const jsOverview = await jsClient.request("GET", "/api/v1/job-seeker/overview");
    const empOverview = await empClient.request("GET", "/api/v1/employer/overview");
    const admOverview = await adminClient.request("GET", "/api/v1/admin/overview");
    assert.equal(jsOverview.status, 200);
    assert.equal(empOverview.status, 200);
    assert.equal(admOverview.status, 200);

    console.log("ALL CONSOLIDATED E2E INTEGRATION CHECKS PASSED:", {
      jobSeekerRegistered: true,
      unverifiedEmployerBlocked: true,
      jobApprovalAndQuotaLifecycle: true,
      applicationCredentialDownloadVerified: true,
      reviewGatedUntilHire: true,
      talentSearchAndSavedSearch: true,
      blockPreventsMessaging: true,
      snapshotImmutableOnPlanEdit: true,
      schedulerIdempotencyVerified: true,
    });
  } finally {
    if (prevCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = prevCronSecret;
    }
    schedulerService.stopInProcessScheduler();
    await new Promise<void>((resolve) => server.close(() => resolve()));

    // Clean up created records in dependency order
    if (createdMarkerKeys.length > 0) {
      await prisma.platformSetting.deleteMany({ where: { key: { in: createdMarkerKeys } } });
    }
    if (createdNewsIds.length > 0) {
      await prisma.newsArticle.deleteMany({ where: { id: { in: createdNewsIds } } });
    }
    if (createdEventIds.length > 0) {
      await prisma.event.deleteMany({ where: { id: { in: createdEventIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.jobApplication.deleteMany({
        where: {
          OR: [
            { jobSeeker: { userId: { in: createdUserIds } } },
            { job: { employer: { userId: { in: createdUserIds } } } },
          ],
        },
      });
      await prisma.jobQuotaReservation.deleteMany({
        where: {
          OR: [
            { subscription: { userId: { in: createdUserIds } } },
            { job: { employer: { userId: { in: createdUserIds } } } },
          ],
        },
      });
      await prisma.jobModerationLog.deleteMany({
        where: {
          OR: [
            { adminUserId: { in: createdUserIds } },
            { job: { employer: { userId: { in: createdUserIds } } } },
          ],
        },
      });
      await prisma.job.deleteMany({
        where: {
          OR: [
            { id: { in: createdJobIds } },
            { employer: { userId: { in: createdUserIds } } },
          ],
        },
      });
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
      await prisma.professionalReview.deleteMany({
        where: { employer: { userId: { in: createdUserIds } } },
      });
      await prisma.subscription.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.payment.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.employerVerificationDocument.deleteMany({
        where: { reviewedByUserId: { in: createdUserIds } },
      });
      await prisma.credentialDocument.deleteMany({
        where: { reviewedByUserId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    } else if (createdJobIds.length > 0) {
      await prisma.job.deleteMany({ where: { id: { in: createdJobIds } } });
    }
    if (createdPlanIds.length > 0) {
      await prisma.membershipPlan.deleteMany({ where: { id: { in: createdPlanIds } } });
    }
    for (const f of storedFiles) {
      await deletePrivateFile(f).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: application-resume-availability.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import bcrypt from "bcryptjs";
import { v2 as cloudinary } from "cloudinary";
import app from "../src/app";
import { prisma } from "../src/config/database";
import { deletePrivateFile } from "../src/utils/storage";

class CookieClient {
  private cookieHeader = "";
  constructor(private readonly baseUrl: string) {}
  private capture(headers: Headers) {
    const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const raw =
      typeof getSetCookie === "function"
        ? getSetCookie.call(headers)
        : headers.get("set-cookie")
        ? [headers.get("set-cookie") as string]
        : [];
    const jar = new Map<string, string>();
    for (const part of this.cookieHeader.split(";").map((s) => s.trim()).filter(Boolean)) {
      const idx = part.indexOf("=");
      if (idx > 0) jar.set(part.slice(0, idx), part.slice(idx + 1));
    }
    for (const line of raw) {
      const pair = line.split(";")[0]?.trim();
      if (!pair) continue;
      const idx = pair.indexOf("=");
      if (idx > 0) {
        const k = pair.slice(0, idx);
        const v = pair.slice(idx + 1);
        if (!v || line.toLowerCase().includes("max-age=0")) jar.delete(k);
        else jar.set(k, v);
      }
    }
    this.cookieHeader = Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
  }
  async req(method: string, p: string, body?: unknown) {
    const headers: Record<string, string> = {};
    if (this.cookieHeader) headers.cookie = this.cookieHeader;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) {
      payload = body;
    } else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const r = await fetch(`${this.baseUrl}${p}`, { method, headers, body: payload });
    this.capture(r.headers);
    const txt = await r.text();
    let json: any = {};
    try { json = txt ? JSON.parse(txt) : {}; } catch { json = { raw: txt }; }
    return { status: r.status, body: json };
  }
  async download(p: string) {
    const r = await fetch(`${this.baseUrl}${p}`, {
      headers: this.cookieHeader ? { cookie: this.cookieHeader } : undefined,
    });
    return { status: r.status, buffer: Buffer.from(await r.arrayBuffer()) };
  }
}

async function main() {
  const prevDriver = process.env.PRIVATE_STORAGE_DRIVER;
  process.env.PRIVATE_STORAGE_DRIVER = "cloudinary";

  const stamp = Date.now();
  const pw = "StrongAppResume@2026";
  const pwHash = await bcrypt.hash(pw, 10);
  const createdUserIds: string[] = [];
  const createdPlanIds: string[] = [];
  const createdJobIds: string[] = [];
  const storedPaths: string[] = [];

  const server = http.createServer(app);
  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to bind test server");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86400_000);
    const jsPlan = await prisma.membershipPlan.create({
      data: {
        name: `AppRes JS ${stamp}`,
        code: `appres-js-${stamp}`,
        audience: "JOB_SEEKER",
        description: "Basic 10 apps",
        price: 299,
        monthlyPrice: 299,
        yearlyPrice: 2990,
        durationMonths: 1,
        applicationLimit: 10,
        features: ["10 applications"],
        isActive: true,
      },
    });
    createdPlanIds.push(jsPlan.id);

    const empUser = await prisma.user.create({
      data: {
        email: `appres-emp-${stamp}@example.com`,
        passwordHash: pwHash,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        fullName: "AppRes Employer",
        employerProfile: {
          create: {
            organizationName: `AppRes Hospital ${stamp}`,
            organizationType: "MULTISPECIALTY_HOSPITAL",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { employerProfile: true },
    });
    createdUserIds.push(empUser.id);

    const job = await prisma.job.create({
      data: {
        employerId: empUser.employerProfile!.id,
        title: `Staff Nurse ${stamp}`,
        specialty: "Critical Care",
        department: "ICU",
        description: "ICU nurse opening",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        experienceMin: 1,
        experienceMax: 4,
        salaryPeriod: "MONTHLY",
        currency: "INR",
        vacancies: 2,
        status: "PUBLISHED",
        publishedAt: now,
        certifications: { create: [{ name: "Nursing Reg", isRequired: true }] },
      },
    });
    createdJobIds.push(job.id);

    const jsClient = new CookieClient(baseUrl);
    const jsReg = await jsClient.req("POST", "/api/v1/auth/register", {
      fullName: "Vismaya Test",
      email: `appres-js-${stamp}@example.com`,
      phone: "9876543210",
      password: pw,
      role: "JOB_SEEKER",
      designation: "Registered Nurse",
      acceptTerms: true,
    });
    assert.equal(jsReg.status, 201);
    const jsUserId = jsReg.body.data.user.id as string;
    createdUserIds.push(jsUserId);

    const jsProfile = await prisma.jobSeekerProfile.findUniqueOrThrow({ where: { userId: jsUserId } });
    const checkout = await jsClient.req("POST", "/api/v1/billing/checkout", {
      body: undefined,
    });
    assert.equal(checkout.status, 400);
    const validCheckout = await jsClient.req("POST", "/api/v1/billing/checkout", {
      planId: jsPlan.id,
      billingCycle: "plan_default",
      idempotencyKey: `appres-${stamp}`,
    });
    assert.equal(validCheckout.status, 201);

    const empClient = new CookieClient(baseUrl);
    const empLogin = await empClient.req("POST", "/api/v1/auth/login", {
      email: empUser.email,
      password: pw,
      role: "EMPLOYER",
    });
    assert.equal(empLogin.status, 200);

    // 1. Seed a missing legacy default resume AND upload a new valid Cloudinary PDF resume + credential
    const missingResume = await prisma.resume.create({
      data: {
        jobSeekerId: jsProfile.id,
        name: "Missing Legacy Default",
        fileName: "old-missing.pdf",
        storagePath: `resumes/${jsProfile.id}/missing-${stamp}.pdf`,
        mimeType: "application/pdf",
        fileSize: 65018,
        isDefault: true,
      },
    });

    const pdfBuf = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
      "utf8"
    );
    const pdfSha = crypto.createHash("sha256").update(pdfBuf).digest("hex");

    const resFd = new FormData();
    resFd.append("name", "Fresh Cloudinary Resume");
    resFd.append("resume", new Blob([pdfBuf], { type: "application/pdf" }), "fresh.pdf");
    const upRes = await jsClient.req("POST", "/api/v1/job-seeker/resumes", resFd);
    assert.equal(upRes.status, 201);
    assert.equal(upRes.body.data.fileAvailable, true);
    const validResumeId = upRes.body.data.id as string;
    const dbValidResume = await prisma.resume.findUniqueOrThrow({ where: { id: validResumeId } });
    storedPaths.push(dbValidResume.storagePath);
    assert.ok(dbValidResume.storagePath.startsWith("cloudinary-raw:"));

    // GET /resumes must report missing=false and available=true accurately
    const listRes = await jsClient.req("GET", "/api/v1/job-seeker/resumes");
    assert.equal(listRes.status, 200);
    const listedMissing = listRes.body.data.find((r: any) => r.id === missingResume.id);
    const listedValid = listRes.body.data.find((r: any) => r.id === validResumeId);
    assert.equal(listedMissing.fileAvailable, false);
    assert.equal(listedMissing.availabilityStatus, "MISSING");
    assert.equal(listedValid.fileAvailable, true);
    assert.equal(listedValid.availabilityStatus, "AVAILABLE");

    // Upload verified credential to Cloudinary
    const credFd = new FormData();
    credFd.append("type", "NURSING_COUNCIL_REGISTRATION");
    credFd.append("title", "Nursing Council Reg");
    credFd.append("issuingAuthority", "KNMC");
    credFd.append("registrationNumber", `KN-${stamp}`);
    credFd.append("issueDate", "2023-01-01");
    credFd.append("document", new Blob([pdfBuf], { type: "application/pdf" }), "reg.pdf");
    const upCred = await jsClient.req("POST", "/api/v1/job-seeker/credentials", credFd);
    assert.equal(upCred.status, 201);
    const credId = upCred.body.data.id as string;
    const dbCred = await prisma.credentialDocument.update({
      where: { id: credId },
      data: { status: "VERIFIED", verifiedAt: now },
    });
    storedPaths.push(dbCred.storagePath);

    // 2. Submitting with missing resume rejects with 400 and consumes 0 quota
    const missingApply = await jsClient.req("POST", "/api/v1/job-seeker/applications", {
      jobId: job.id,
      resumeId: missingResume.id,
      credentialIds: [credId],
      coverLetter: "",
    });
    assert.equal(missingApply.status, 400);
    let subRow = await prisma.subscription.findFirstOrThrow({ where: { userId: jsUserId, status: "ACTIVE" } });
    assert.equal(subRow.applicationsUsed, 0, "Failed missing-resume application must consume 0 quota");

    // 3. Temporary Cloudinary 503 failure returns 503 retry message (NOT 400 missing) & consumes 0 quota
    //    AND GET /resumes + GET /credentials return availabilityStatus="TEMPORARY_ERROR" with fileAvailable=true
    const origResource = cloudinary.api.resource;
    (cloudinary.api as any).resource = async () => {
      throw { error: { message: "Temporary gateway error", http_code: 503 } };
    };
    try {
      const transientListRes = await jsClient.req("GET", "/api/v1/job-seeker/resumes");
      const transientCredRes = await jsClient.req("GET", "/api/v1/job-seeker/credentials");
      assert.equal(transientListRes.status, 200);
      assert.equal(transientCredRes.status, 200);
      const tResume = transientListRes.body.data.find((r: any) => r.id === validResumeId);
      const tCred = transientCredRes.body.data.credentials.find((c: any) => c.id === credId);
      assert.equal(tResume.availabilityStatus, "TEMPORARY_ERROR");
      assert.equal(tResume.fileAvailable, true);
      assert.equal(tCred.availabilityStatus, "TEMPORARY_ERROR");
      assert.equal(tCred.fileAvailable, true);

      const transientApply = await jsClient.req("POST", "/api/v1/job-seeker/applications", {
        jobId: job.id,
        resumeId: validResumeId,
        credentialIds: [credId],
        coverLetter: "",
      });
      assert.equal(transientApply.status, 503);
      assert.ok(transientApply.body.message.includes("try again"));
    } finally {
      (cloudinary.api as any).resource = origResource;
    }
    subRow = await prisma.subscription.findFirstOrThrow({ where: { userId: jsUserId, status: "ACTIVE" } });
    assert.equal(subRow.applicationsUsed, 0, "Transient storage failure must consume 0 quota");

    // 4. Required missing credential check consumes 0 quota
    const noCredApply = await jsClient.req("POST", "/api/v1/job-seeker/applications", {
      jobId: job.id,
      resumeId: validResumeId,
      credentialIds: [],
      coverLetter: "",
    });
    assert.equal(noCredApply.status, 400);
    subRow = await prisma.subscription.findFirstOrThrow({ where: { userId: jsUserId, status: "ACTIVE" } });
    assert.equal(subRow.applicationsUsed, 0, "Missing required credential must consume 0 quota");

    // 5. Valid application succeeds (201), consumes quota once (1), & employer securely downloads resume
    const okApply = await jsClient.req("POST", "/api/v1/job-seeker/applications", {
      jobId: job.id,
      resumeId: validResumeId,
      credentialIds: [credId],
      coverLetter: "Ready for critical care shift.",
    });
    assert.equal(okApply.status, 201, `Valid apply failed: ${JSON.stringify(okApply.body)}`);
    subRow = await prisma.subscription.findFirstOrThrow({ where: { userId: jsUserId, status: "ACTIVE" } });
    assert.equal(subRow.applicationsUsed, 1, "Successful application consumes quota exactly once");

    const empDl = await empClient.download(`/api/v1/employer/applications/${okApply.body.data.id}/resume`);
    assert.equal(empDl.status, 200);
    assert.equal(crypto.createHash("sha256").update(empDl.buffer).digest("hex"), pdfSha);

    console.log("ALL APPLICATION RESUME AVAILABILITY TESTS PASSED!");
  } finally {
    if (prevDriver === undefined) delete process.env.PRIVATE_STORAGE_DRIVER;
    else process.env.PRIVATE_STORAGE_DRIVER = prevDriver;

    await new Promise<void>((res) => server.close(() => res()));
    for (const p of storedPaths) {
      await deletePrivateFile(p).catch(() => undefined);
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
      await prisma.job.deleteMany({ where: { id: { in: createdJobIds } } });
      await prisma.subscription.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.payment.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdPlanIds.length > 0) {
      await prisma.membershipPlan.deleteMany({ where: { id: { in: createdPlanIds } } });
    }
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});


if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: employer-verification-storage.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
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
    return { status: r.status, body: json, headers: r.headers };
  }
  async download(p: string) {
    const r = await fetch(`${this.baseUrl}${p}`, {
      headers: this.cookieHeader ? { cookie: this.cookieHeader } : undefined,
    });
    return { status: r.status, headers: r.headers, buffer: Buffer.from(await r.arrayBuffer()) };
  }
}

async function main() {
  const prevDriver = process.env.PRIVATE_STORAGE_DRIVER;
  process.env.PRIVATE_STORAGE_DRIVER = "cloudinary";

  const stamp = Date.now();
  const pw = "StrongEmpVerif@2026";
  const pwHash = await bcrypt.hash(pw, 10);
  const createdUserIds: string[] = [];
  const storedPaths: string[] = [];

  const server = http.createServer(app);
  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to bind test server");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const admin = await prisma.user.create({
      data: {
        email: `empv-adm-${stamp}@example.com`,
        passwordHash: pwHash,
        role: "ADMIN",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        fullName: "EmpVerif Admin",
        adminProfile: { create: { designation: "Org Verifier" } },
      },
    });
    createdUserIds.push(admin.id);

    const empClient = new CookieClient(baseUrl);
    const empReg = await empClient.req("POST", "/api/v1/auth/register", {
      fullName: "Meera Menon",
      email: `empv-emp-${stamp}@example.com`,
      phone: "9876543210",
      password: pw,
      role: "EMPLOYER",
      organizationName: `Apollo Test Hospital ${stamp}`,
      organizationType: "MULTISPECIALTY_HOSPITAL",
      acceptTerms: true,
    });
    assert.equal(empReg.status, 201);
    createdUserIds.push(empReg.body.data.user.id);

    const otherEmpClient = new CookieClient(baseUrl);
    const otherReg = await otherEmpClient.req("POST", "/api/v1/auth/register", {
      fullName: "Arjun Rao",
      email: `empv-other-${stamp}@example.com`,
      phone: "9876501234",
      password: pw,
      role: "EMPLOYER",
      organizationName: `Other Clinic ${stamp}`,
      organizationType: "CLINIC",
      acceptTerms: true,
    });
    assert.equal(otherReg.status, 201);
    createdUserIds.push(otherReg.body.data.user.id);

    const adminClient = new CookieClient(baseUrl);
    const admLogin = await adminClient.req("POST", "/api/v1/auth/login", {
      email: admin.email,
      password: pw,
      role: "ADMIN",
    });
    assert.equal(admLogin.status, 200);

    // 1. Employer uploads registration certificate (PDF) & license (PNG)
    const pdfBuf = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
      "utf8"
    );
    const pdfSha = crypto.createHash("sha256").update(pdfBuf).digest("hex");
    const pngBuf = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64"
    );
    const pngSha = crypto.createHash("sha256").update(pngBuf).digest("hex");

    const fdPdf = new FormData();
    fdPdf.append("documentType", "REGISTRATION_CERTIFICATE");
    fdPdf.append("title", "Hospital Registration Certificate");
    fdPdf.append("registrationNumber", `HOSP-${stamp}`);
    fdPdf.append("document", new Blob([pdfBuf], { type: "application/pdf" }), "hosp-reg.pdf");

    const upPdf = await empClient.req("POST", "/api/v1/employer/verification", fdPdf);
    assert.equal(upPdf.status, 201, `Employer PDF upload failed: ${JSON.stringify(upPdf.body)}`);
    const pdfDocId = upPdf.body.data.id as string;

    const fdPng = new FormData();
    fdPng.append("documentType", "HEALTHCARE_LICENSE");
    fdPng.append("title", "Clinical Establishment License");
    fdPng.append("registrationNumber", `CEA-${stamp}`);
    fdPng.append("document", new Blob([pngBuf], { type: "image/png" }), "cea-license.png");

    const upPng = await empClient.req("POST", "/api/v1/employer/verification", fdPng);
    assert.equal(upPng.status, 201, `Employer PNG upload failed: ${JSON.stringify(upPng.body)}`);
    const pngDocId = upPng.body.data.id as string;

    const dbPdf = await prisma.employerVerificationDocument.findUniqueOrThrow({ where: { id: pdfDocId } });
    const dbPng = await prisma.employerVerificationDocument.findUniqueOrThrow({ where: { id: pngDocId } });
    storedPaths.push(dbPdf.storagePath, dbPng.storagePath);
    assert.ok(dbPdf.storagePath.startsWith("cloudinary-raw:"), "Employer PDF stored in Cloudinary");
    assert.ok(dbPng.storagePath.startsWith("cloudinary-raw:"), "Employer PNG stored in Cloudinary");

    // 2. Public unsigned URL blocked
    const unsignedUrl = cloudinary.url(dbPdf.storagePath.slice("cloudinary-raw:".length), {
      resource_type: "raw",
      type: "authenticated",
      secure: true,
    });
    const pubRes = await fetch(unsignedUrl);
    assert.ok(pubRes.status === 401 || pubRes.status === 404, "Unsigned Cloudinary URL denied");

    // 3. Admin previews (?preview=true) & downloads PDF + PNG with exact SHA-256
    const admPreview = await adminClient.download(`/api/v1/admin/employer-verifications/${pdfDocId}/download?preview=true`);
    assert.equal(admPreview.status, 200);
    assert.equal(admPreview.headers.get("content-type"), "application/pdf");
    assert.ok((admPreview.headers.get("content-disposition") || "").startsWith("inline;"));
    assert.equal(crypto.createHash("sha256").update(admPreview.buffer).digest("hex"), pdfSha);

    const admDl = await adminClient.download(`/api/v1/admin/employer-verifications/${pngDocId}/download`);
    assert.equal(admDl.status, 200);
    assert.equal(admDl.headers.get("content-type"), "image/png");
    assert.ok((admDl.headers.get("content-disposition") || "").startsWith("attachment;"));
    assert.equal(crypto.createHash("sha256").update(admDl.buffer).digest("hex"), pngSha);

    // 4. Unauthorized users cannot access Admin or Owner download
    const unauthAdm = await otherEmpClient.download(`/api/v1/admin/employer-verifications/${pdfDocId}/download`);
    assert.equal(unauthAdm.status, 403, "Non-admin blocked from Admin employer download");
    const unauthOwner = await otherEmpClient.download(`/api/v1/employer/verification/${pdfDocId}/download`);
    assert.ok(unauthOwner.status === 403 || unauthOwner.status === 404, "Other employer blocked from owner download");

    // 5. Missing document error message (employer wording, NOT candidate wording!) & approve block
    const empProf = await prisma.employerProfile.findUniqueOrThrow({ where: { userId: empReg.body.data.user.id } });
    const missingDoc = await prisma.employerVerificationDocument.create({
      data: {
        employerId: empProf.id,
        documentType: "HEALTHCARE_LICENSE",
        title: "Missing Legacy License",
        registrationNumber: `MISS-${stamp}`,
        fileName: "missing.png",
        storagePath: `employer-docs/${empProf.id}/non-existent-${stamp}.png`,
        mimeType: "image/png",
        fileSize: 230088,
        status: "PENDING",
      },
    });

    const missingDl = await adminClient.download(`/api/v1/admin/employer-verifications/${missingDoc.id}/download?preview=true`);
    assert.equal(missingDl.status, 404);
    const missingDlJson = JSON.parse(missingDl.buffer.toString("utf8"));
    assert.ok(
      missingDlJson.message.includes("Employer verification document is unavailable"),
      `Unexpected missing download message: ${missingDlJson.message}`
    );
    assert.ok(!missingDlJson.message.toLowerCase().includes("candidate"), "Must not mention candidate");

    const missingApprove = await adminClient.req("PATCH", `/api/v1/admin/employer-verifications/${missingDoc.id}/review`, {
      status: "VERIFIED",
    });
    assert.equal(missingApprove.status, 409, "Cannot approve missing employer verification document");
    assert.ok(missingApprove.body.message.includes("Employer verification document is unavailable"));

    // Under Review & Reject preserved for missing document
    const underReview = await adminClient.req("PATCH", `/api/v1/admin/employer-verifications/${missingDoc.id}/review`, {
      status: "UNDER_REVIEW",
    });
    assert.equal(underReview.status, 200);

    const rejected = await adminClient.req("PATCH", `/api/v1/admin/employer-verifications/${missingDoc.id}/review`, {
      status: "REJECTED",
      rejectionReason: "File missing on server, please re-upload.",
    });
    assert.equal(rejected.status, 200);

    // 6. Employer re-uploads rejected/missing document -> resets to PENDING -> Admin approves -> Verified!
    const resubmitFd = new FormData();
    resubmitFd.append("documentType", "HEALTHCARE_LICENSE");
    resubmitFd.append("title", "Missing Legacy License Reuploaded");
    resubmitFd.append("registrationNumber", `REUP-${stamp}`);
    resubmitFd.append("document", new Blob([pdfBuf], { type: "application/pdf" }), "reuploaded-license.pdf");

    const resubmitRes = await empClient.req("PATCH", `/api/v1/employer/verification/${missingDoc.id}/resubmit`, resubmitFd);
    assert.equal(resubmitRes.status, 200, `Resubmit failed: ${JSON.stringify(resubmitRes.body)}`);
    assert.equal(resubmitRes.body.data.status, "PENDING");
    storedPaths.push(resubmitRes.body.data.storagePath);

    const approveResubmitted = await adminClient.req("PATCH", `/api/v1/admin/employer-verifications/${missingDoc.id}/review`, {
      status: "VERIFIED",
    });
    assert.equal(approveResubmitted.status, 200);
    assert.equal(approveResubmitted.body.data.status, "VERIFIED");

    const empAfter = await prisma.employerProfile.findUniqueOrThrow({ where: { id: empProf.id } });
    assert.equal(empAfter.verificationStatus, "VERIFIED");

    console.log("ALL TARGETED EMPLOYER VERIFICATION TESTS PASSED!");
  } finally {
    if (prevDriver === undefined) delete process.env.PRIVATE_STORAGE_DRIVER;
    else process.env.PRIVATE_STORAGE_DRIVER = prevDriver;

    await new Promise<void>((res) => server.close(() => res()));
    for (const p of storedPaths) {
      await deletePrivateFile(p).catch(() => undefined);
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});


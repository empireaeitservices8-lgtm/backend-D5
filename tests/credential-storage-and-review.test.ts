if (
  !process.env.DATABASE_URL?.includes("127.0.0.1:3307") ||
  !process.env.DATABASE_URL?.includes("d5_connect_isolated")
) {
  throw new Error(
    "ABORT: credential-storage-and-review.test.ts must ONLY run against isolated 127.0.0.1:3307/d5_connect_isolated!"
  );
}

import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import bcrypt from "bcryptjs";
import { v2 as cloudinary } from "cloudinary";
import app from "../src/app";
import { prisma } from "../src/config/database";
import { deletePrivateFile, savePrivateFile } from "../src/utils/storage";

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
  const pw = "StrongCredPass@2026";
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
        email: `cred-adm-${stamp}@example.com`,
        passwordHash: pwHash,
        role: "ADMIN",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        fullName: "Credential Admin",
        adminProfile: { create: { designation: "Verifier" } },
      },
    });
    createdUserIds.push(admin.id);

    const jsClient = new CookieClient(baseUrl);
    const jsReg = await jsClient.req("POST", "/api/v1/auth/register", {
      fullName: "Ananya Nair",
      email: `cred-js-${stamp}@example.com`,
      phone: "9876543210",
      password: pw,
      role: "JOB_SEEKER",
      designation: "Registered Nurse",
      acceptTerms: true,
    });
    assert.equal(jsReg.status, 201);
    createdUserIds.push(jsReg.body.data.user.id);

    const outsiderClient = new CookieClient(baseUrl);
    const outsiderReg = await outsiderClient.req("POST", "/api/v1/auth/register", {
      fullName: "Kiran Das",
      email: `cred-out-${stamp}@example.com`,
      phone: "9876501234",
      password: pw,
      role: "JOB_SEEKER",
      designation: "Pharmacist",
      acceptTerms: true,
    });
    assert.equal(outsiderReg.status, 201);
    createdUserIds.push(outsiderReg.body.data.user.id);

    const adminClient = new CookieClient(baseUrl);
    const admLogin = await adminClient.req("POST", "/api/v1/auth/login", {
      email: admin.email,
      password: pw,
      role: "ADMIN",
    });
    assert.equal(admLogin.status, 200);

    // 1. Job Seeker uploads valid PDF credential + PNG credential (Cloudinary private driver enabled)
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
    fdPdf.append("type", "NURSING_COUNCIL_REGISTRATION");
    fdPdf.append("title", "Kerala Nursing Council Reg");
    fdPdf.append("issuingAuthority", "KNMC");
    fdPdf.append("registrationNumber", `KNMC-${stamp}`);
    fdPdf.append("issueDate", "2023-05-01");
    fdPdf.append("document", new Blob([pdfBuf], { type: "application/pdf" }), "knmc.pdf");

    const upPdf = await jsClient.req("POST", "/api/v1/job-seeker/credentials", fdPdf);
    assert.equal(upPdf.status, 201, `PDF upload failed: ${JSON.stringify(upPdf.body)}`);
    const pdfCredId = upPdf.body.data.id as string;

    const fdPng = new FormData();
    fdPng.append("type", "PROFESSIONAL_LICENSE");
    fdPng.append("title", "BLS Card Image");
    fdPng.append("issuingAuthority", "AHA");
    fdPng.append("registrationNumber", `AHA-${stamp}`);
    fdPng.append("issueDate", "2024-01-15");
    fdPng.append("document", new Blob([pngBuf], { type: "image/png" }), "bls-card.png");

    const upPng = await jsClient.req("POST", "/api/v1/job-seeker/credentials", fdPng);
    assert.equal(upPng.status, 201, `PNG upload failed: ${JSON.stringify(upPng.body)}`);
    const pngCredId = upPng.body.data.id as string;

    const dbPdf = await prisma.credentialDocument.findUniqueOrThrow({ where: { id: pdfCredId } });
    const dbPng = await prisma.credentialDocument.findUniqueOrThrow({ where: { id: pngCredId } });
    storedPaths.push(dbPdf.storagePath, dbPng.storagePath);
    assert.ok(dbPdf.storagePath.startsWith("cloudinary-raw:"), "PDF stored in Cloudinary private raw");
    assert.ok(dbPng.storagePath.startsWith("cloudinary-raw:"), "PNG stored in Cloudinary private raw");

    // 2. Unsigned public Cloudinary URL must NOT grant access
    const unsignedPdfRes = await fetch(
      cloudinary.url(dbPdf.storagePath.slice("cloudinary-raw:".length), {
        resource_type: "raw",
        type: "authenticated",
        secure: true,
      })
    );
    assert.ok(unsignedPdfRes.status === 401 || unsignedPdfRes.status === 404, "Private Cloudinary object rejects public access");

    // 3. Admin previews (?preview=true) and downloads PDF & PNG -> exact SHA-256 & headers
    const admPdfPreview = await adminClient.download(`/api/v1/admin/credentials/${pdfCredId}/download?preview=true`);
    assert.equal(admPdfPreview.status, 200);
    assert.equal(admPdfPreview.headers.get("content-type"), "application/pdf");
    assert.ok((admPdfPreview.headers.get("content-disposition") || "").startsWith("inline;"));
    assert.equal(crypto.createHash("sha256").update(admPdfPreview.buffer).digest("hex"), pdfSha);

    const admPngDl = await adminClient.download(`/api/v1/admin/credentials/${pngCredId}/download`);
    assert.equal(admPngDl.status, 200);
    assert.equal(admPngDl.headers.get("content-type"), "image/png");
    assert.ok((admPngDl.headers.get("content-disposition") || "").startsWith("attachment;"));
    assert.equal(crypto.createHash("sha256").update(admPngDl.buffer).digest("hex"), pngSha);

    // 4. Unauthorized users blocked from Admin and Owner endpoints
    const outAdmDl = await outsiderClient.download(`/api/v1/admin/credentials/${pdfCredId}/download`);
    assert.equal(outAdmDl.status, 403, "Non-admin blocked from Admin download");
    const outOwnerDl = await outsiderClient.download(`/api/v1/job-seeker/credentials/${pdfCredId}/download`);
    assert.ok(outOwnerDl.status === 403 || outOwnerDl.status === 404, "Other Job Seeker blocked from owner download");

    // 5. Admin approves valid accessible credential -> succeeds & marks user verified
    const approvePdf = await adminClient.req("PATCH", `/api/v1/admin/credentials/${pdfCredId}/review`, {
      status: "VERIFIED",
    });
    assert.equal(approvePdf.status, 200, "Admin approve with valid document succeeds");
    assert.equal(approvePdf.body.data.status, "VERIFIED");

    // 6. Missing document cannot be approved, but Under Review and Reject still work
    const jsProf = await prisma.jobSeekerProfile.findUniqueOrThrow({ where: { userId: jsReg.body.data.user.id } });
    const missingCred = await prisma.credentialDocument.create({
      data: {
        jobSeekerId: jsProf.id,
        type: "MEDICAL_COUNCIL_REGISTRATION",
        title: "Missing Legacy File",
        issuingAuthority: "NMC",
        registrationNumber: `NMC-${stamp}`,
        issueDate: new Date("2021-01-01"),
        fileName: "missing.jpg",
        storagePath: `credentials/${jsProf.id}/non-existent-${stamp}.jpg`,
        mimeType: "image/jpeg",
        fileSize: 5109902,
        status: "PENDING",
      },
    });

    const missingApprove = await adminClient.req("PATCH", `/api/v1/admin/credentials/${missingCred.id}/review`, {
      status: "VERIFIED",
    });
    assert.equal(missingApprove.status, 409, "Approving missing credential document must be rejected");
    assert.ok(
      missingApprove.body.message.includes("Credential document is unavailable"),
      `Unexpected missing approve message: ${missingApprove.body.message}`
    );

    const missingDl = await adminClient.download(`/api/v1/admin/credentials/${missingCred.id}/download?preview=true`);
    assert.equal(missingDl.status, 404, "Missing credential download returns 404");

    const missingUnderReview = await adminClient.req("PATCH", `/api/v1/admin/credentials/${missingCred.id}/review`, {
      status: "UNDER_REVIEW",
    });
    assert.equal(missingUnderReview.status, 200, "Under Review still allowed on missing doc");

    const missingReject = await adminClient.req("PATCH", `/api/v1/admin/credentials/${missingCred.id}/review`, {
      status: "REJECTED",
      rejectionReason: "Document unavailable, please re-upload.",
    });
    assert.equal(missingReject.status, 200, "Reject still allowed so Admin can request re-upload");

    // 7. Existing resume upload/download unaffected
    const resFd = new FormData();
    resFd.append("name", "Targeted Resume");
    resFd.append("resume", new Blob([pdfBuf], { type: "application/pdf" }), "target-resume.pdf");
    const upRes = await jsClient.req("POST", "/api/v1/job-seeker/resumes", resFd);
    assert.equal(upRes.status, 201);
    const dbRes = await prisma.resume.findUniqueOrThrow({ where: { id: upRes.body.data.id } });
    storedPaths.push(dbRes.storagePath);
    const dlRes = await jsClient.download(`/api/v1/job-seeker/resumes/${dbRes.id}/download`);
    assert.equal(dlRes.status, 200);
    assert.equal(crypto.createHash("sha256").update(dlRes.buffer).digest("hex"), pdfSha);

    // Chat attachment storage helper check
    const chatSaved = await savePrivateFile({
      folder: "chat-attachments",
      ownerId: jsReg.body.data.user.id,
      originalName: "chat-check.pdf",
      buffer: pdfBuf,
      extension: "pdf",
    });
    storedPaths.push(chatSaved.storagePath);
    assert.ok(chatSaved.storagePath.startsWith("cloudinary-raw:"));

    console.log("ALL TARGETED CREDENTIAL TESTS PASSED!");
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

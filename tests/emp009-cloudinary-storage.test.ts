import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import express from "express";
import { env } from "../src/config/env";
import { prisma } from "../src/config/database";
import { authService } from "../src/services/auth.service";
import { resumeService } from "../src/services/resume.service";
import { applicationService } from "../src/services/application.service";
import { billingService } from "../src/services/billing.service";
import { deletePrivateFile, privateFileExists } from "../src/utils/storage";
import resumeRoutes from "../src/routes/resume.routes";
import employerAppRoutes from "../src/routes/employerApplication.routes";
import { errorHandler } from "../src/middleware/error.middleware";

async function main() {
  // Force Cloudinary raw authenticated driver solely within this isolated test process
  process.env.PRIVATE_STORAGE_DRIVER = "cloudinary";

  if (
    !process.env.CLOUDINARY_CLOUD_NAME ||
    !process.env.CLOUDINARY_API_KEY ||
    !process.env.CLOUDINARY_API_SECRET
  ) {
    throw new Error("Cloudinary credentials are required for EMP-009 test");
  }

  const stamp = Date.now();
  const plainPw = "StrongPass@1234";
  const pw = await bcrypt.hash(plainPw, 10);
  const createdStoragePaths: string[] = [];
  const createdUserIds: string[] = [];
  let jobId = "";

  const basic = await prisma.membershipPlan.findFirstOrThrow({
    where: { audience: "JOB_SEEKER", isActive: true },
    orderBy: { price: "asc" },
  });
  const starter = await prisma.membershipPlan.findFirstOrThrow({
    where: { audience: "EMPLOYER", isActive: true },
    orderBy: { price: "asc" },
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/v1/job-seeker/resumes", resumeRoutes);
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
    const seeker = await prisma.user.create({
      data: {
        fullName: "Cloud Seeker",
        email: `emp009_js_${stamp}@test.local`,
        passwordHash: pw,
        role: "JOB_SEEKER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        jobSeekerProfile: {
          create: {
            designation: "Registered Nurse",
            specialty: "Nursing",
            city: "Kochi",
            state: "Kerala",
            country: "India",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { jobSeekerProfile: true },
    });
    createdUserIds.push(seeker.id);

    const otherSeeker = await prisma.user.create({
      data: {
        fullName: "Other Seeker",
        email: `emp009_otherjs_${stamp}@test.local`,
        passwordHash: pw,
        role: "JOB_SEEKER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        jobSeekerProfile: {
          create: {
            designation: "Staff Nurse",
            specialty: "Nursing",
            city: "Kochi",
            state: "Kerala",
            country: "India",
          },
        },
      },
    });
    createdUserIds.push(otherSeeker.id);

    const emp = await prisma.user.create({
      data: {
        fullName: "Cloud Employer",
        email: `emp009_emp_${stamp}@test.local`,
        passwordHash: pw,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        employerProfile: {
          create: {
            organizationName: `Cloud Hospital ${stamp}`,
            organizationType: "Hospital",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { employerProfile: true },
    });
    createdUserIds.push(emp.id);

    const otherEmp = await prisma.user.create({
      data: {
        fullName: "Unrelated Employer",
        email: `emp009_otheremp_${stamp}@test.local`,
        passwordHash: pw,
        role: "EMPLOYER",
        status: "ACTIVE",
        isVerified: true,
        emailVerified: true,
        employerProfile: {
          create: {
            organizationName: `Other Clinic ${stamp}`,
            organizationType: "Clinic",
            verificationStatus: "VERIFIED",
          },
        },
      },
    });
    createdUserIds.push(otherEmp.id);

    await billingService.testCheckout(seeker.id, { planId: basic.id, mode: "NEW" });
    await billingService.testCheckout(emp.id, { planId: starter.id, mode: "NEW" });

    const job = await prisma.job.create({
      data: {
        employerId: emp.employerProfile!.id,
        title: `EMP009 Cloudinary Nurse ${stamp}`,
        specialty: "Nursing",
        description: "Verify private Cloudinary resume download authorization.",
        jobType: "FULL_TIME",
        workMode: "ON_SITE",
        country: "India",
        state: "Kerala",
        city: "Kochi",
        vacancies: 2,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    jobId = job.id;

    // 1. Upload private PDF via resumeService with CLOUDINARY active
    const pdfBuf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
    const uploaded = await resumeService.uploadResume(
      seeker.id,
      { name: "Cloud Verified CV", isDefault: true },
      {
        originalname: "cloud-nurse-cv.pdf",
        buffer: pdfBuf,
        size: pdfBuf.length,
        mimetype: "application/pdf",
      } as Express.Multer.File
    );

    const dbResume = await prisma.resume.findUniqueOrThrow({
      where: { id: uploaded.id },
    });
    createdStoragePaths.push(dbResume.storagePath);
    assert(
      dbResume.storagePath.startsWith("cloudinary-raw:d5-connect/private/resumes/"),
      `Expected cloudinary-raw storagePath, got ${dbResume.storagePath}`
    );
    assert.equal(await privateFileExists(dbResume.storagePath), true);

    // 2. Apply with Cloudinary-stored resume
    const application = await applicationService.applyForJob(seeker.id, {
      jobId: job.id,
      resumeId: uploaded.id,
    });

    const jsSession = await authService.login({
      email: seeker.email!,
      password: plainPw,
      role: "JOB_SEEKER",
    });
    const otherJsSession = await authService.login({
      email: otherSeeker.email!,
      password: plainPw,
      role: "JOB_SEEKER",
    });
    const empSession = await authService.login({
      email: emp.email!,
      password: plainPw,
      role: "EMPLOYER",
    });
    const otherEmpSession = await authService.login({
      email: otherEmp.email!,
      password: plainPw,
      role: "EMPLOYER",
    });

    // 3. Unauthenticated request rejected (401)
    const unauthRes = await fetch(
      `${baseUrl}/api/v1/employer/applications/${application.id}/resume`
    );
    assert.equal(unauthRes.status, 401);

    // 4. Non-owner job seeker download blocked (404)
    const foreignJsRes = await fetch(
      `${baseUrl}/api/v1/job-seeker/resumes/${uploaded.id}/download`,
      {
        headers: {
          Cookie: `${env.COOKIE_NAME}=${otherJsSession.token}`,
        },
      }
    );
    assert.equal(foreignJsRes.status, 404);

    // 5. Unrelated employer application resume download blocked (404)
    const foreignEmpRes = await fetch(
      `${baseUrl}/api/v1/employer/applications/${application.id}/resume`,
      {
        headers: {
          Cookie: `${env.COOKIE_NAME}=${otherEmpSession.token}`,
        },
      }
    );
    assert.equal(foreignEmpRes.status, 404);

    // 6. Owner job seeker inline preview (?preview=true)
    const jsPreview = await fetch(
      `${baseUrl}/api/v1/job-seeker/resumes/${uploaded.id}/download?preview=true`,
      {
        headers: {
          Cookie: `${env.COOKIE_NAME}=${jsSession.token}`,
        },
      }
    );
    assert.equal(jsPreview.status, 200);
    assert.equal(jsPreview.headers.get("content-type"), "application/pdf");
    assert.match(jsPreview.headers.get("content-disposition") || "", /^inline; filename=/);
    const jsPreviewBytes = Buffer.from(await jsPreview.arrayBuffer());
    assert.equal(jsPreviewBytes.subarray(0, 5).toString("ascii"), "%PDF-");

    // 7. Authorized employer preview & attachment download
    const empPreview = await fetch(
      `${baseUrl}/api/v1/employer/applications/${application.id}/resume?preview=true`,
      {
        headers: {
          Cookie: `${env.COOKIE_NAME}=${empSession.token}`,
        },
      }
    );
    assert.equal(empPreview.status, 200);
    assert.match(empPreview.headers.get("content-disposition") || "", /^inline; filename=/);

    const empDownload = await fetch(
      `${baseUrl}/api/v1/employer/applications/${application.id}/resume`,
      {
        headers: {
          Cookie: `${env.COOKIE_NAME}=${empSession.token}`,
        },
      }
    );
    assert.equal(empDownload.status, 200);
    assert.equal(empDownload.headers.get("content-type"), "application/pdf");
    assert.match(
      empDownload.headers.get("content-disposition") || "",
      /^attachment; filename="cloud-nurse-cv\.pdf"$/
    );
    const empDownloadBytes = Buffer.from(await empDownload.arrayBuffer());
    assert.equal(empDownloadBytes.subarray(0, 5).toString("ascii"), "%PDF-");

    console.log(
      "EMP009_CLOUDINARY_STORAGE_VERIFIED: upload, signed preview, attachment download, and 401/404 access controls passed."
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const sp of createdStoragePaths) {
      await deletePrivateFile(sp);
    }
    if (jobId) {
      await prisma.jobApplication.deleteMany({ where: { jobId } }).catch(() => {});
      await prisma.job.deleteMany({ where: { id: jobId } }).catch(() => {});
    }
    if (createdUserIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("EMP009_CLOUDINARY_TEST_FAILED:", err);
  process.exit(1);
});

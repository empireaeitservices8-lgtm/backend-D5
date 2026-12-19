import { z } from "zod";
import { prisma } from "../config/database";
import { Prisma, type VerificationStatus } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import {
  MAX_EMPLOYER_DOCS_PER_ORG,
  VERIFICATION_DOC_MAX_SIZE_BYTES,
  deletePrivateFile,
  privateFileExists,
  savePrivateFile,
} from "../utils/storage";
import { createNotification } from "./notification.service";
import { recordAuditLog } from "./audit.service";

const employerDocPayloadSchema = z.object({
  documentType: z.string().trim().min(2).max(100),
  title: z.string().trim().min(2).max(255),
  registrationNumber: z.string().trim().max(120).optional(),
});

const reviewSchema = z.object({
  status: z.enum(["UNDER_REVIEW", "VERIFIED", "REJECTED"]),
  rejectionReason: z.string().trim().max(1000).optional(),
});

function getFileExtension(mimeType: string) {
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/jpeg") return "jpg";
  throw new AppError("Unsupported document type", 400);
}

async function syncEmployerVerificationStatus(
  tx: Prisma.TransactionClient,
  employerId: string
) {
  const docs = await tx.employerVerificationDocument.findMany({
    where: { employerId },
    select: { status: true },
  });

  const hasVerified = docs.some((d) => d.status === "VERIFIED");
  const hasUnderReview = docs.some((d) => d.status === "UNDER_REVIEW");
  const hasPending = docs.some((d) => d.status === "PENDING");
  const hasRejected = docs.some((d) => d.status === "REJECTED");

  let nextStatus: VerificationStatus = "PENDING";
  if (hasVerified) nextStatus = "VERIFIED";
  else if (hasUnderReview) nextStatus = "UNDER_REVIEW";
  else if (hasPending) nextStatus = "PENDING";
  else if (hasRejected) nextStatus = "REJECTED";

  const employer = await tx.employerProfile.update({
    where: { id: employerId },
    data: { verificationStatus: nextStatus },
    select: { userId: true },
  });

  await tx.user.update({
    where: { id: employer.userId },
    data: { isVerified: nextStatus === "VERIFIED" },
  });
}

export const employerVerificationService = {
  async listDocuments(userId: string) {
    const employer = await prisma.employerProfile.findUnique({
      where: { userId },
      select: { id: true, verificationStatus: true, organizationName: true },
    });
    if (!employer) throw new AppError("Employer profile not found", 404);

    const documents = await prisma.employerVerificationDocument.findMany({
      where: { employerId: employer.id },
      orderBy: { updatedAt: "desc" },
    });

    return {
      verificationStatus: employer.verificationStatus,
      organizationName: employer.organizationName,
      documents: documents.map((d) => ({
        id: d.id,
        documentType: d.documentType,
        title: d.title,
        registrationNumber: d.registrationNumber ?? "",
        fileName: d.fileName,
        fileSize: d.fileSize,
        mimeType: d.mimeType,
        fileUrl: `/api/v1/employer/verification/${d.id}/download`,
        status: d.status,
        rejectionReason: d.rejectionReason ?? undefined,
        submittedAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
        verifiedAt: d.verifiedAt?.toISOString(),
      })),
    };
  },

  async submitDocument(
    userId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    if (!file || !file.buffer?.length) {
      throw new AppError("Please upload a verification document", 400);
    }
    if (file.size > VERIFICATION_DOC_MAX_SIZE_BYTES) {
      throw new AppError("Document must not exceed 5 MB", 400);
    }

    const payload = employerDocPayloadSchema.parse(body);
    const employer = await prisma.employerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!employer) throw new AppError("Employer profile not found", 404);

    const count = await prisma.employerVerificationDocument.count({
      where: { employerId: employer.id },
    });
    if (count >= MAX_EMPLOYER_DOCS_PER_ORG) {
      throw new AppError(
        `Maximum limit of ${MAX_EMPLOYER_DOCS_PER_ORG} documents reached`,
        400
      );
    }

    const ext = getFileExtension(file.mimetype);
    const stored = await savePrivateFile({
      folder: "employer-docs",
      ownerId: employer.id,
      originalName: file.originalname,
      buffer: file.buffer,
      extension: ext,
    });

    try {
      return await prisma.employerVerificationDocument.create({
        data: {
          employerId: employer.id,
          documentType: payload.documentType,
          title: payload.title,
          registrationNumber: payload.registrationNumber || null,
          fileName: stored.safeFileName,
          storagePath: stored.storagePath,
          mimeType: file.mimetype,
          fileSize: file.size,
          status: "PENDING",
        },
      });
    } catch (error) {
      await deletePrivateFile(stored.storagePath);
      throw error;
    }
  },

  async resubmitDocument(
    userId: string,
    documentId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    if (!file || !file.buffer?.length) {
      throw new AppError("Please upload an updated document", 400);
    }
    if (file.size > VERIFICATION_DOC_MAX_SIZE_BYTES) {
      throw new AppError("Document must not exceed 5 MB", 400);
    }

    const payload = employerDocPayloadSchema.parse(body);
    const employer = await prisma.employerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!employer) throw new AppError("Employer profile not found", 404);

    const existing = await prisma.employerVerificationDocument.findFirst({
      where: { id: documentId, employerId: employer.id },
    });
    if (!existing) throw new AppError("Verification document not found", 404);

    const ext = getFileExtension(file.mimetype);
    const stored = await savePrivateFile({
      folder: "employer-docs",
      ownerId: employer.id,
      originalName: file.originalname,
      buffer: file.buffer,
      extension: ext,
    });

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const doc = await tx.employerVerificationDocument.update({
          where: { id: existing.id },
          data: {
            documentType: payload.documentType,
            title: payload.title,
            registrationNumber: payload.registrationNumber || null,
            fileName: stored.safeFileName,
            storagePath: stored.storagePath,
            mimeType: file.mimetype,
            fileSize: file.size,
            status: "PENDING",
            rejectionReason: null,
            reviewedByUserId: null,
            verifiedAt: null,
          },
        });
        await syncEmployerVerificationStatus(tx, employer.id);
        return doc;
      });
      await deletePrivateFile(existing.storagePath);
      return updated;
    } catch (error) {
      await deletePrivateFile(stored.storagePath);
      throw error;
    }
  },

  async deleteDocument(userId: string, documentId: string) {
    const employer = await prisma.employerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!employer) throw new AppError("Employer profile not found", 404);

    const existing = await prisma.employerVerificationDocument.findFirst({
      where: { id: documentId, employerId: employer.id },
    });
    if (!existing) throw new AppError("Verification document not found", 404);

    await prisma.$transaction(async (tx) => {
      await tx.employerVerificationDocument.delete({ where: { id: existing.id } });
      await syncEmployerVerificationStatus(tx, employer.id);
    });
    await deletePrivateFile(existing.storagePath);
  },

  async getDownloadForOwner(userId: string, documentId: string) {
    const employer = await prisma.employerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!employer) throw new AppError("Employer profile not found", 404);

    const doc = await prisma.employerVerificationDocument.findFirst({
      where: { id: documentId, employerId: employer.id },
    });
    if (!doc) throw new AppError("Verification document not found", 404);
    return doc;
  },

  // Admin methods
  async listQueueForAdmin(query: { status?: string; search?: string; page?: number; limit?: number }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);
    const status = query.status as VerificationStatus | undefined;

    const where: Prisma.EmployerVerificationDocumentWhereInput = {
      ...(status ? { status } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search } },
              { registrationNumber: { contains: query.search } },
              { employer: { organizationName: { contains: query.search } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.employerVerificationDocument.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          employer: {
            select: {
              id: true,
              organizationName: true,
              organizationType: true,
              city: true,
              state: true,
              verificationStatus: true,
              user: { select: { id: true, fullName: true, email: true } },
            },
          },
        },
      }),
      prisma.employerVerificationDocument.count({ where }),
    ]);

    return {
      items: rows.map((d) => ({
        id: d.id,
        documentType: d.documentType,
        title: d.title,
        registrationNumber: d.registrationNumber ?? "",
        fileName: d.fileName,
        fileSize: d.fileSize,
        mimeType: d.mimeType,
        fileUrl: `/api/v1/admin/employer-verifications/${d.id}/download`,
        status: d.status,
        rejectionReason: d.rejectionReason ?? undefined,
        submittedAt: d.createdAt.toISOString(),
        verifiedAt: d.verifiedAt?.toISOString(),
        employer: {
          id: d.employer.id,
          userId: d.employer.user.id,
          organizationName: d.employer.organizationName,
          organizationType: d.employer.organizationType,
          contactName: d.employer.user.fullName,
          email: d.employer.user.email,
          location: [d.employer.city, d.employer.state]
            .filter(Boolean)
            .join(", "),
          verificationStatus: d.employer.verificationStatus,
        },
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async reviewByAdmin(adminUserId: string, documentId: string, body: unknown) {
    const payload = reviewSchema.parse(body);

    if (payload.status === "REJECTED" && !payload.rejectionReason?.trim()) {
      throw new AppError("Rejection reason is required", 400);
    }

    if (payload.status === "VERIFIED") {
      const targetDoc = await prisma.employerVerificationDocument.findUnique({
        where: { id: documentId },
        select: { id: true, storagePath: true },
      });
      if (!targetDoc) throw new AppError("Document not found", 404);
      const docAvailable = await privateFileExists(targetDoc.storagePath);
      if (!docAvailable) {
        throw new AppError(
          "Employer verification document is unavailable. Please request the employer to re-upload the document.",
          409
        );
      }
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employerVerificationDocument.findUnique({
        where: { id: documentId },
        include: {
          employer: {
            select: { id: true, userId: true, organizationName: true },
          },
        },
      });
      if (!existing) throw new AppError("Document not found", 404);

      const updated = await tx.employerVerificationDocument.update({
        where: { id: existing.id },
        data: {
          status: payload.status,
          rejectionReason:
            payload.status === "REJECTED"
              ? payload.rejectionReason?.trim() ?? null
              : null,
          reviewedByUserId: adminUserId,
          verifiedAt: payload.status === "VERIFIED" ? new Date() : null,
        },
      });

      await syncEmployerVerificationStatus(tx, existing.employer.id);

      await createNotification(tx, {
        userId: existing.employer.userId,
        type: "VERIFICATION_UPDATE",
        title: `Organization Verification ${payload.status.replaceAll("_", " ")}`,
        message:
          payload.status === "VERIFIED"
            ? `${existing.employer.organizationName} verification document "${existing.title}" has been approved.`
            : payload.status === "REJECTED"
              ? `Verification document "${existing.title}" was rejected: ${payload.rejectionReason}`
              : `Verification document "${existing.title}" is now under review.`,
        link: "/employer/verification",
        entityType: "EmployerVerificationDocument",
        entityId: existing.id,
      });

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: `EMPLOYER_VERIFICATION_${payload.status}`,
        entityType: "EmployerVerificationDocument",
        entityId: existing.id,
        metadata: {
          organizationName: existing.employer.organizationName,
          status: payload.status,
        },
      });

      return updated;
    });
  },

  async getDownloadForAdmin(documentId: string) {
    const doc = await prisma.employerVerificationDocument.findUnique({
      where: { id: documentId },
    });
    if (!doc) throw new AppError("Document not found", 404);
    return doc;
  },
};


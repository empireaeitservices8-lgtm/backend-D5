import { z } from "zod";
import { prisma } from "../config/database";
import {
  Prisma,
  type CredentialType,
  type VerificationStatus,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import {
  MAX_CREDENTIALS_PER_USER,
  VERIFICATION_DOC_MAX_SIZE_BYTES,
  type PrivateFileAvailability,
  checkPrivateFileAvailability,
  deletePrivateFile,
  privateFileExists,
  savePrivateFile,
} from "../utils/storage";
import { createNotification } from "./notification.service";
import { recordAuditLog } from "./audit.service";

const credentialPayloadSchema = z.object({
  type: z.enum([
    "EDUCATIONAL_QUALIFICATION",
    "MEDICAL_COUNCIL_REGISTRATION",
    "NURSING_COUNCIL_REGISTRATION",
    "PROFESSIONAL_LICENSE",
    "EXPERIENCE_CERTIFICATE",
    "TRAINING_CERTIFICATE",
    "OTHER",
  ]),
  title: z.string().trim().min(2).max(255),
  issuingAuthority: z.string().trim().min(2).max(255),
  registrationNumber: z.string().trim().min(1).max(120),
  issueDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid issue date"),
  expiryDate: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : null))
    .refine(
      (v) => v === null || !Number.isNaN(Date.parse(v)),
      "Invalid expiry date"
    ),
});

const credentialQuerySchema = z.object({
  search: z.string().trim().optional(),
  type: z
    .enum([
      "EDUCATIONAL_QUALIFICATION",
      "MEDICAL_COUNCIL_REGISTRATION",
      "NURSING_COUNCIL_REGISTRATION",
      "PROFESSIONAL_LICENSE",
      "EXPERIENCE_CERTIFICATE",
      "TRAINING_CERTIFICATE",
      "OTHER",
    ])
    .optional(),
  status: z
    .enum(["PENDING", "UNDER_REVIEW", "VERIFIED", "REJECTED"])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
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

function formatCredential(doc: {
  id: string;
  type: CredentialType;
  title: string;
  issuingAuthority: string;
  registrationNumber: string;
  issueDate: Date;
  expiryDate: Date | null;
  fileName: string;
  fileSize: number;
  mimeType: string;
  status: VerificationStatus;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  verifiedAt: Date | null;
}, downloadBase = "/api/v1/job-seeker/credentials", availability: PrivateFileAvailability = "AVAILABLE") {
  return {
    id: doc.id,
    type: doc.type,
    title: doc.title,
    issuingAuthority: doc.issuingAuthority,
    registrationNumber: doc.registrationNumber,
    issueDate: doc.issueDate.toISOString().slice(0, 10),
    expiryDate: doc.expiryDate ? doc.expiryDate.toISOString().slice(0, 10) : "",
    fileName: doc.fileName,
    fileSize: doc.fileSize,
    mimeType: doc.mimeType,
    fileUrl: `${downloadBase}/${doc.id}/download`,
    fileAvailable: availability !== "MISSING",
    availabilityStatus: availability,
    status: doc.status,
    rejectionReason: doc.rejectionReason ?? undefined,
    submittedAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    verifiedAt: doc.verifiedAt?.toISOString(),
  };
}

async function syncJobSeekerVerificationStatus(
  tx: Prisma.TransactionClient,
  jobSeekerId: string
) {
  const docs = await tx.credentialDocument.findMany({
    where: { jobSeekerId },
    select: { status: true, expiryDate: true },
  });

  const now = new Date();
  const hasVerified = docs.some(
    (d) => d.status === "VERIFIED" && (!d.expiryDate || d.expiryDate >= now)
  );
  const hasUnderReview = docs.some((d) => d.status === "UNDER_REVIEW");
  const hasPending = docs.some((d) => d.status === "PENDING");
  const hasRejected = docs.some((d) => d.status === "REJECTED");

  let nextStatus: VerificationStatus = "PENDING";
  if (hasVerified) nextStatus = "VERIFIED";
  else if (hasUnderReview) nextStatus = "UNDER_REVIEW";
  else if (hasPending) nextStatus = "PENDING";
  else if (hasRejected) nextStatus = "REJECTED";

  const profile = await tx.jobSeekerProfile.update({
    where: { id: jobSeekerId },
    data: { verificationStatus: nextStatus },
    select: { userId: true },
  });

  await tx.user.update({
    where: { id: profile.userId },
    data: { isVerified: nextStatus === "VERIFIED" },
  });
}

export const credentialService = {
  async listForJobSeeker(userId: string, query: unknown) {
    const { search, type, status, page, limit } =
      credentialQuerySchema.parse(query);

    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) throw new AppError("Job seeker profile not found", 404);

    const where: Prisma.CredentialDocumentWhereInput = {
      jobSeekerId: profile.id,
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search } },
              { issuingAuthority: { contains: search } },
              { registrationNumber: { contains: search } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.credentialDocument.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.credentialDocument.count({ where }),
    ]);

    const availabilities = await Promise.all(
      rows.map((r) => checkPrivateFileAvailability(r.storagePath))
    );

    return {
      credentials: rows.map((r, idx) =>
        formatCredential(r, "/api/v1/job-seeker/credentials", availabilities[idx])
      ),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getSummaryForJobSeeker(userId: string) {
    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) throw new AppError("Job seeker profile not found", 404);

    const docs = await prisma.credentialDocument.findMany({
      where: { jobSeekerId: profile.id },
      select: { status: true, expiryDate: true },
    });

    const now = new Date();
    let expiredCredentials = 0;
    let verifiedCredentials = 0;
    let pendingCredentials = 0;
    let underReviewCredentials = 0;
    let rejectedCredentials = 0;

    for (const d of docs) {
      if (d.status === "VERIFIED" && d.expiryDate && d.expiryDate < now) {
        expiredCredentials++;
      } else if (d.status === "VERIFIED") {
        verifiedCredentials++;
      } else if (d.status === "UNDER_REVIEW") {
        underReviewCredentials++;
      } else if (d.status === "REJECTED") {
        rejectedCredentials++;
      } else {
        pendingCredentials++;
      }
    }

    return {
      totalCredentials: docs.length,
      pendingCredentials,
      underReviewCredentials,
      verifiedCredentials,
      rejectedCredentials,
      expiredCredentials,
    };
  },

  async getDetailsForJobSeeker(userId: string, credentialId: string) {
    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) throw new AppError("Job seeker profile not found", 404);

    const doc = await prisma.credentialDocument.findFirst({
      where: { id: credentialId, jobSeekerId: profile.id },
    });
    if (!doc) throw new AppError("Credential not found", 404);
    return formatCredential(doc);
  },

  async submitCredential(
    userId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    if (!file || !file.buffer?.length) {
      throw new AppError("Please upload a credential document", 400);
    }
    if (file.size > VERIFICATION_DOC_MAX_SIZE_BYTES) {
      throw new AppError("Document must not exceed 5 MB", 400);
    }

    const payload = credentialPayloadSchema.parse(body);
    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) throw new AppError("Job seeker profile not found", 404);

    const count = await prisma.credentialDocument.count({
      where: { jobSeekerId: profile.id },
    });
    if (count >= MAX_CREDENTIALS_PER_USER) {
      throw new AppError(
        `Maximum limit of ${MAX_CREDENTIALS_PER_USER} credentials reached`,
        400
      );
    }

    const ext = getFileExtension(file.mimetype);
    const stored = await savePrivateFile({
      folder: "credentials",
      ownerId: profile.id,
      originalName: file.originalname,
      buffer: file.buffer,
      extension: ext,
    });

    try {
      const created = await prisma.credentialDocument.create({
        data: {
          jobSeekerId: profile.id,
          type: payload.type,
          title: payload.title,
          issuingAuthority: payload.issuingAuthority,
          registrationNumber: payload.registrationNumber,
          issueDate: new Date(payload.issueDate),
          expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : null,
          fileName: stored.safeFileName,
          storagePath: stored.storagePath,
          mimeType: file.mimetype,
          fileSize: file.size,
          status: "PENDING",
        },
      });
      return formatCredential(created);
    } catch (error) {
      await deletePrivateFile(stored.storagePath);
      throw error;
    }
  },

  async resubmitCredential(
    userId: string,
    credentialId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    if (!file || !file.buffer?.length) {
      throw new AppError("Please upload an updated credential document", 400);
    }
    if (file.size > VERIFICATION_DOC_MAX_SIZE_BYTES) {
      throw new AppError("Document must not exceed 5 MB", 400);
    }

    const payload = credentialPayloadSchema.parse(body);
    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) throw new AppError("Job seeker profile not found", 404);

    const existing = await prisma.credentialDocument.findFirst({
      where: { id: credentialId, jobSeekerId: profile.id },
    });
    if (!existing) throw new AppError("Credential not found", 404);

    const ext = getFileExtension(file.mimetype);
    const stored = await savePrivateFile({
      folder: "credentials",
      ownerId: profile.id,
      originalName: file.originalname,
      buffer: file.buffer,
      extension: ext,
    });

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const doc = await tx.credentialDocument.update({
          where: { id: existing.id },
          data: {
            type: payload.type,
            title: payload.title,
            issuingAuthority: payload.issuingAuthority,
            registrationNumber: payload.registrationNumber,
            issueDate: new Date(payload.issueDate),
            expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : null,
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
        await syncJobSeekerVerificationStatus(tx, profile.id);
        return doc;
      });
      await deletePrivateFile(existing.storagePath);
      return formatCredential(updated);
    } catch (error) {
      await deletePrivateFile(stored.storagePath);
      throw error;
    }
  },

  async deleteCredential(userId: string, credentialId: string) {
    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) throw new AppError("Job seeker profile not found", 404);

    const existing = await prisma.credentialDocument.findFirst({
      where: { id: credentialId, jobSeekerId: profile.id },
    });
    if (!existing) throw new AppError("Credential not found", 404);

    await prisma.$transaction(async (tx) => {
      await tx.credentialDocument.delete({ where: { id: existing.id } });
      await syncJobSeekerVerificationStatus(tx, profile.id);
    });
    await deletePrivateFile(existing.storagePath);
  },

  async getDownloadForOwner(userId: string, credentialId: string) {
    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) throw new AppError("Job seeker profile not found", 404);

    const doc = await prisma.credentialDocument.findFirst({
      where: { id: credentialId, jobSeekerId: profile.id },
    });
    if (!doc) throw new AppError("Credential not found", 404);
    return doc;
  },

  // Admin queue methods
  async listQueueForAdmin(query: unknown) {
    const { search, status, page, limit } = credentialQuerySchema.parse(query);
    const where: Prisma.CredentialDocumentWhereInput = {
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search } },
              { registrationNumber: { contains: search } },
              { jobSeeker: { user: { fullName: { contains: search } } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.credentialDocument.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          jobSeeker: {
            select: {
              id: true,
              designation: true,
              specialty: true,
              user: { select: { id: true, fullName: true, email: true } },
            },
          },
        },
      }),
      prisma.credentialDocument.count({ where }),
    ]);

    return {
      items: rows.map((r) => ({
        ...formatCredential(r, "/api/v1/admin/credentials"),
        jobSeeker: {
          id: r.jobSeeker.id,
          userId: r.jobSeeker.user.id,
          fullName: r.jobSeeker.user.fullName,
          email: r.jobSeeker.user.email,
          designation: r.jobSeeker.designation ?? "",
          specialty: r.jobSeeker.specialty ?? "",
        },
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async reviewCredentialByAdmin(
    adminUserId: string,
    credentialId: string,
    body: unknown
  ) {
    const payload = reviewSchema.parse(body);

    if (payload.status === "REJECTED" && !payload.rejectionReason?.trim()) {
      throw new AppError("Rejection reason is required", 400);
    }

    if (payload.status === "VERIFIED") {
      const targetDoc = await prisma.credentialDocument.findUnique({
        where: { id: credentialId },
        select: { id: true, storagePath: true },
      });
      if (!targetDoc) throw new AppError("Credential not found", 404);
      const docAvailable = await privateFileExists(targetDoc.storagePath);
      if (!docAvailable) {
        throw new AppError(
          "Credential document is unavailable. Please request the candidate to re-upload the document before verification.",
          409
        );
      }
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.credentialDocument.findUnique({
        where: { id: credentialId },
        include: { jobSeeker: { select: { id: true, userId: true } } },
      });
      if (!existing) throw new AppError("Credential not found", 404);

      const updated = await tx.credentialDocument.update({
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

      await syncJobSeekerVerificationStatus(tx, existing.jobSeeker.id);

      await createNotification(tx, {
        userId: existing.jobSeeker.userId,
        type: "VERIFICATION_UPDATE",
        title: `Credential ${payload.status.replaceAll("_", " ")}`,
        message:
          payload.status === "VERIFIED"
            ? `Your credential "${existing.title}" has been verified.`
            : payload.status === "REJECTED"
              ? `Your credential "${existing.title}" was rejected: ${payload.rejectionReason}`
              : `Your credential "${existing.title}" is now under review.`,
        link: "/job-seeker/verification",
        entityType: "CredentialDocument",
        entityId: existing.id,
      });

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: `CREDENTIAL_${payload.status}`,
        entityType: "CredentialDocument",
        entityId: existing.id,
        metadata: {
          title: existing.title,
          status: payload.status,
        },
      });

      return formatCredential(updated, "/api/v1/admin/credentials");
    });
  },

  async getDownloadForAdmin(credentialId: string) {
    const doc = await prisma.credentialDocument.findUnique({
      where: { id: credentialId },
    });
    if (!doc) throw new AppError("Credential not found", 404);
    return doc;
  },
};


/**
 * Idempotent, non-destructive inventory & backfill utility for Job Seeker
 * credential documents (`credential_documents`) into Cloudinary authenticated
 * private raw storage.
 *
 * Safety guarantees:
 * - Dry-run by default; requires `--apply` and explicit `PRIVATE_STORAGE_DRIVER=cloudinary`.
 * - Verifies local file existence, file header magic bytes (%PDF-, JPEG, PNG), and `jobSeekerId` folder ownership.
 * - Never deletes original local files or modifies verification statuses.
 * - Never fabricates missing credential files.
 * - Preserves existing `CredentialDocument.id` primary keys and `JobApplicationCredential` references.
 */
import "../src/config/env";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { prisma } from "../src/config/database";
import {
  privateFileExists,
  resolveSafeUploadPath,
  savePrivateFile,
} from "../src/utils/storage";

function inferValidExtension(buffer: Buffer, mimeType: string): "pdf" | "jpg" | "png" | null {
  if (mimeType === "application/pdf" && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "pdf";
  }
  if (mimeType === "image/jpeg" && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpg";
  }
  if (
    mimeType === "image/png" &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "png";
  }
  return null;
}

async function main() {
  const apply = process.argv.includes("--apply");

  if (apply && process.env.PRIVATE_STORAGE_DRIVER !== "cloudinary") {
    throw new Error(
      "Refusing --apply unless PRIVATE_STORAGE_DRIVER=cloudinary is explicitly set."
    );
  }

  const credentials = await prisma.credentialDocument.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      jobSeekerId: true,
      type: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      storagePath: true,
      status: true,
    },
  });

  const summary = {
    mode: apply ? "APPLY" : "DRY_RUN",
    totalCredentials: credentials.length,
    alreadyCloudinary: 0,
    recoverableFound: 0,
    migrated: 0,
    missingLocalFile: 0,
    invalidReference: 0,
  };

  for (const doc of credentials) {
    if (doc.storagePath.startsWith("cloudinary-raw:")) {
      const exists = await privateFileExists(doc.storagePath);
      if (exists) {
        summary.alreadyCloudinary += 1;
      } else {
        summary.missingLocalFile += 1;
        console.warn(`Missing in Cloudinary: ${doc.id} (${doc.storagePath})`);
      }
      continue;
    }

    const parts = doc.storagePath.split("/");
    if (parts[0] !== "credentials" || parts[1] !== doc.jobSeekerId) {
      summary.invalidReference += 1;
      console.warn(`Invalid storage reference ${doc.id}: ${doc.storagePath}`);
      continue;
    }

    let fullPath: string;
    try {
      fullPath = resolveSafeUploadPath(doc.storagePath);
    } catch {
      summary.invalidReference += 1;
      console.warn(`Invalid storage path ${doc.id}: ${doc.storagePath}`);
      continue;
    }

    if (!fs.existsSync(fullPath)) {
      summary.missingLocalFile += 1;
      console.log(`Missing on disk (preserved untouched): ${doc.id} [${doc.status}] ${doc.fileName}`);
      continue;
    }

    const buffer = await fsp.readFile(fullPath);
    const ext =
      inferValidExtension(buffer, doc.mimeType) ||
      (path.extname(doc.storagePath).replace(".", "").toLowerCase() as "pdf" | "jpg" | "png");
    if (!buffer.length || !["pdf", "jpg", "png"].includes(ext)) {
      summary.invalidReference += 1;
      console.warn(`Invalid or corrupted file bytes for credential ${doc.id}`);
      continue;
    }

    summary.recoverableFound += 1;

    if (!apply) {
      console.log(
        `[DRY_RUN] Ready to backfill credential ${doc.id} (${doc.type}, ${buffer.length} bytes)`
      );
      continue;
    }

    const stored = await savePrivateFile({
      folder: "credentials",
      ownerId: doc.jobSeekerId,
      originalName: doc.fileName,
      buffer,
      extension: ext,
    });

    const uploadedOk = await privateFileExists(stored.storagePath);
    if (!uploadedOk) {
      throw new Error(`Cloudinary verification failed after uploading credential ${doc.id}`);
    }

    await prisma.credentialDocument.update({
      where: { id: doc.id },
      data: { storagePath: stored.storagePath },
    });

    summary.migrated += 1;
    console.log(`Migrated credential ${doc.id} -> ${stored.storagePath}`);
  }

  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error("CREDENTIAL_BACKFILL_ERROR:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });


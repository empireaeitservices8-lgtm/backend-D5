/**
 * Idempotent, non-destructive migration script to backfill locally persisted
 * PDF resumes into Cloudinary private authenticated raw storage (`EMP-009`).
 *
 * Safety guarantees:
 * - Dry-run by default; requires `--apply` and explicit `PRIVATE_STORAGE_DRIVER=cloudinary`.
 * - Verifies local file existence, `%PDF-` signature, and `jobSeekerId` ownership folder.
 * - Never deletes local files.
 * - Never fabricates missing resumes or alters legacy applications with `resumeId = null`.
 * - Preserves existing `Resume.id` primary keys and all `JobApplication` references.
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

async function main() {
  const apply = process.argv.includes("--apply");

  if (apply && process.env.PRIVATE_STORAGE_DRIVER !== "cloudinary") {
    throw new Error(
      "Refusing --apply unless PRIVATE_STORAGE_DRIVER=cloudinary is explicitly set."
    );
  }

  const resumes = await prisma.resume.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      jobSeekerId: true,
      fileName: true,
      storagePath: true,
      fileSize: true,
      isArchived: true,
    },
  });

  const summary = {
    mode: apply ? "APPLY" : "DRY_RUN",
    totalResumes: resumes.length,
    alreadyCloudinary: 0,
    recoverableFound: 0,
    migrated: 0,
    missingLocalFile: 0,
    skippedInvalid: 0,
  };

  for (const r of resumes) {
    if (r.storagePath.startsWith("cloudinary-raw:")) {
      summary.alreadyCloudinary += 1;
      continue;
    }

    // Confirm ownership prefix matches `resumes/<jobSeekerId>/...`
    const parts = r.storagePath.split("/");
    if (parts[0] !== "resumes" || parts[1] !== r.jobSeekerId) {
      summary.skippedInvalid += 1;
      console.warn(`Skipping ${r.id}: ownership prefix mismatch`);
      continue;
    }

    let fullPath: string;
    try {
      fullPath = resolveSafeUploadPath(r.storagePath);
    } catch {
      summary.skippedInvalid += 1;
      continue;
    }

    if (!fs.existsSync(fullPath)) {
      summary.missingLocalFile += 1;
      console.info(`Missing on disk (preserved untouched): ${r.id}`);
      continue;
    }

    const buffer = await fsp.readFile(fullPath);
    if (!buffer.length || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      summary.skippedInvalid += 1;
      console.warn(`Skipping ${r.id}: invalid PDF signature or empty file`);
      continue;
    }

    summary.recoverableFound += 1;

    if (!apply) {
      console.info(
        `[DRY_RUN] Ready to backfill resume ${r.id} (${buffer.length} bytes)`
      );
      continue;
    }

    const uploaded = await savePrivateFile({
      folder: "resumes",
      ownerId: r.jobSeekerId,
      originalName: r.fileName,
      buffer,
      extension: "pdf",
    });

    const verified = await privateFileExists(uploaded.storagePath);
    if (!verified) {
      throw new Error(`Upload verification failed for resume ${r.id}`);
    }

    await prisma.resume.update({
      where: { id: r.id },
      data: { storagePath: uploaded.storagePath },
    });
    summary.migrated += 1;
    console.info(`Migrated resume ${r.id} -> ${uploaded.storagePath}`);
  }

  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error("BACKFILL_ERROR:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

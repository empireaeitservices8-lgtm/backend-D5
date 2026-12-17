import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Response } from "express";

import { AppError } from "./AppError";

const UPLOADS_ROOT = path.resolve(process.cwd(), "uploads");

export const RESUME_MAX_SIZE_BYTES =
  Number(process.env.RESUME_MAX_SIZE_BYTES) || 5 * 1024 * 1024;
export const MAX_RESUMES_PER_USER =
  Number(process.env.MAX_RESUMES_PER_USER) || 5;
export const VERIFICATION_DOC_MAX_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_CREDENTIALS_PER_USER = 20;
export const MAX_EMPLOYER_DOCS_PER_ORG = 15;

export function resolveSafeUploadPath(relativePath: string): string {
  const normalized = relativePath.replace(/^\/+/, "");
  const resolved = path.resolve(UPLOADS_ROOT, normalized);

  if (
    resolved !== UPLOADS_ROOT &&
    !resolved.startsWith(`${UPLOADS_ROOT}${path.sep}`)
  ) {
    throw new AppError("Invalid storage path", 400);
  }

  return resolved;
}

export async function savePrivateFile(options: {
  folder: "resumes" | "credentials" | "employer-docs";
  ownerId: string;
  originalName: string;
  buffer: Buffer;
  extension: string;
}): Promise<{ storagePath: string; safeFileName: string }> {
  const cleanExt = options.extension.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  const safeBase = path
    .basename(options.originalName, path.extname(options.originalName))
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);

  const safeFileName = `${safeBase || "document"}.${cleanExt}`;
  const relativePath = path.posix.join(
    options.folder,
    options.ownerId,
    `${randomUUID()}.${cleanExt}`
  );
  const fullPath = resolveSafeUploadPath(relativePath);

  await fsp.mkdir(path.dirname(fullPath), { recursive: true });
  await fsp.writeFile(fullPath, options.buffer);

  return {
    storagePath: relativePath,
    safeFileName,
  };
}

export async function deletePrivateFile(
  relativePath: string | null | undefined
): Promise<void> {
  if (!relativePath) return;

  try {
    const fullPath = resolveSafeUploadPath(relativePath);
    await fsp.unlink(fullPath);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err?.code !== "ENOENT") {
      console.error("Failed to delete file:", err);
    }
  }
}

export async function streamPrivateFile(
  res: Response,
  options: {
    storagePath: string;
    fileName: string;
    mimeType: string;
    inline?: boolean;
  }
): Promise<void> {
  const fullPath = resolveSafeUploadPath(options.storagePath);

  try {
    await fsp.access(fullPath, fs.constants.R_OK);
  } catch {
    throw new AppError("File not found on server", 404);
  }

  const sanitizedName = options.fileName.replace(/["\\\r\n]/g, "_");
  const disposition = options.inline ? "inline" : "attachment";

  res.setHeader("Content-Type", options.mimeType);
  res.setHeader(
    "Content-Disposition",
    `${disposition}; filename="${sanitizedName}"`
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");

  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(fullPath);
    stream.on("error", reject);
    res.on("finish", resolve);
    stream.pipe(res);
  });
}


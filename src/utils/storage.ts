import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import type { UploadApiResponse } from "cloudinary";

import cloudinary from "../config/cloudinary";
import { AppError } from "./AppError";

const UPLOADS_ROOT = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.resolve(process.cwd(), "uploads");

const CLOUDINARY_RAW_PREFIX = "cloudinary-raw:";

function isCloudinaryPrivateDriverEnabled(): boolean {
  return (
    process.env.PRIVATE_STORAGE_DRIVER === "cloudinary" &&
    Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
    )
  );
}

export const RESUME_MAX_SIZE_BYTES =
  Number(process.env.RESUME_MAX_SIZE_BYTES) || 5 * 1024 * 1024;
export const MAX_RESUMES_PER_USER =
  Number(process.env.MAX_RESUMES_PER_USER) || 5;
export const VERIFICATION_DOC_MAX_SIZE_BYTES = 5 * 1024 * 1024;
export const CHAT_ATTACHMENT_MAX_SIZE_BYTES = 5 * 1024 * 1024;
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

export type PrivateFileAvailability =
  | "AVAILABLE"
  | "MISSING"
  | "TEMPORARY_ERROR";

export async function checkPrivateFileAvailability(
  storagePath: string | null | undefined
): Promise<PrivateFileAvailability> {
  if (!storagePath || !storagePath.trim()) return "MISSING";

  if (storagePath.startsWith(CLOUDINARY_RAW_PREFIX)) {
    const publicId = storagePath.slice(CLOUDINARY_RAW_PREFIX.length).trim();
    if (!publicId) return "MISSING";
    try {
      const resource = await cloudinary.api.resource(publicId, {
        resource_type: "raw",
        type: "authenticated",
      });
      return Number(resource?.bytes ?? 0) > 0 ? "AVAILABLE" : "MISSING";
    } catch (err: unknown) {
      const httpCode =
        (err as { http_code?: number; error?: { http_code?: number } })?.error
          ?.http_code ?? (err as { http_code?: number })?.http_code;
      if (httpCode === 404) {
        return "MISSING";
      }
      return "TEMPORARY_ERROR";
    }
  }

  try {
    const fullPath = resolveSafeUploadPath(storagePath);
    const stat = await fsp.stat(fullPath);
    return stat.isFile() && stat.size > 0 ? "AVAILABLE" : "MISSING";
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return "MISSING";
    }
    if (err instanceof AppError && err.statusCode === 400) {
      return "MISSING";
    }
    return "TEMPORARY_ERROR";
  }
}

export async function privateFileExists(
  storagePath: string | null | undefined
): Promise<boolean> {
  return (await checkPrivateFileAvailability(storagePath)) === "AVAILABLE";
}

export async function savePrivateFile(options: {
  folder: "resumes" | "credentials" | "employer-docs" | "chat-attachments";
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

  if (isCloudinaryPrivateDriverEnabled()) {
    const publicId = `d5-connect/private/${options.folder}/${options.ownerId}/${randomUUID()}.${cleanExt}`;
    const uploaded = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          resource_type: "raw",
          type: "authenticated",
          public_id: publicId,
          overwrite: false,
          timeout: 60000,
        },
        (err, res) => {
          if (err || !res) {
            return reject(
              new AppError("Unable to store private document securely.", 502)
            );
          }
          resolve(res);
        }
      );
      stream.on("error", () =>
        reject(new AppError("Unable to store private document securely.", 502))
      );
      stream.end(options.buffer);
    });

    return {
      storagePath: `${CLOUDINARY_RAW_PREFIX}${uploaded.public_id}`,
      safeFileName,
    };
  }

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

  if (relativePath.startsWith(CLOUDINARY_RAW_PREFIX)) {
    const publicId = relativePath.slice(CLOUDINARY_RAW_PREFIX.length);
    if (!publicId) return;
    try {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: "raw",
        type: "authenticated",
      });
    } catch (error) {
      console.error("Failed to delete Cloudinary private asset:", error);
    }
    return;
  }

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
    missingMessage?: string;
  }
): Promise<void> {
  const sanitizedName = options.fileName.replace(/["\\\r\n]/g, "_");
  const disposition = options.inline ? "inline" : "attachment";
  const missingMsg =
    options.missingMessage || "Requested file is not available on the server.";

  if (options.storagePath.startsWith(CLOUDINARY_RAW_PREFIX)) {
    const publicId = options.storagePath.slice(CLOUDINARY_RAW_PREFIX.length);
    if (!publicId) throw new AppError(missingMsg, 404);

    const ext =
      path.extname(publicId).replace(".", "") ||
      path.extname(sanitizedName).replace(".", "") ||
      "pdf";
    const signedUrl = cloudinary.utils.private_download_url(publicId, ext, {
      resource_type: "raw",
      type: "authenticated",
      expires_at: Math.floor(Date.now() / 1000) + 120,
    });

    const upstream = await fetch(signedUrl);
    if (!upstream.ok) {
      throw new AppError(missingMsg, upstream.status === 404 ? 404 : 502);
    }
    const buf = Buffer.from(await upstream.arrayBuffer());

    res.setHeader("Content-Type", options.mimeType);
    res.setHeader(
      "Content-Disposition",
      `${disposition}; filename="${sanitizedName}"`
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(buf);
    return;
  }

  const fullPath = resolveSafeUploadPath(options.storagePath);

  try {
    await fsp.access(fullPath, fs.constants.R_OK);
  } catch {
    throw new AppError(missingMsg, 404);
  }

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

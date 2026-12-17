import sharp from "sharp";
import type { UploadApiResponse } from "cloudinary";
import cloudinary from "../config/cloudinary";
import { AppError } from "./AppError";

export async function optimizeAndUploadImage(options: {
  buffer: Buffer;
  publicId: string;
  width: number;
  height: number;
}): Promise<string> {
  if (
    !process.env.CLOUDINARY_CLOUD_NAME ||
    !process.env.CLOUDINARY_API_KEY ||
    !process.env.CLOUDINARY_API_SECRET
  ) {
    throw new AppError("Image storage is not configured", 503);
  }

  let optimizedBuffer: Buffer;
  try {
    const image = sharp(options.buffer, {
      limitInputPixels: 25000000,
      failOn: "error",
    });
    const metadata = await image.metadata();
    if (
      !metadata.format ||
      !["jpeg", "png", "webp"].includes(metadata.format)
    ) {
      throw new AppError("Invalid image format", 400);
    }

    optimizedBuffer = await image
      .rotate()
      .resize(options.width, options.height, {
        fit: "cover",
        position: "centre",
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toBuffer();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("Invalid or corrupted image file", 400);
  }

  const result = await new Promise<UploadApiResponse>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: "image",
        public_id: options.publicId,
        overwrite: true,
        invalidate: true,
        format: "webp",
        timeout: 60000,
      },
      (error, res) => {
        if (error || !res) {
          return reject(
            new AppError("Unable to upload image to storage", 502)
          );
        }
        resolve(res);
      }
    );

    stream.on("error", () => {
      reject(new AppError("Unable to upload image to storage", 502));
    });

    stream.end(optimizedBuffer);
  });

  return result.secure_url;
}


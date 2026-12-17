
import sharp from "sharp";
import {
  UploadApiResponse,
  UploadApiErrorResponse,
} from "cloudinary";

import cloudinary from "../config/cloudinary";
import { profileRepository } from "../repositories/profile.repository";
import { profileService } from "./profile.service";
import { AppError } from "../utils/AppError";

// ==========================================
// VALIDATE AND OPTIMIZE IMAGE
// ==========================================

const optimizeImage = async (
  buffer: Buffer
): Promise<Buffer> => {
  try {
    const image = sharp(buffer, {
      limitInputPixels: 25000000,
      failOn: "error",
    });

    const metadata = await image.metadata();

    const allowedFormats = [
      "jpeg",
      "png",
      "webp",
    ];

    if (
      !metadata.format ||
      !allowedFormats.includes(metadata.format)
    ) {
      throw new AppError(
        "Invalid image format",
        400
      );
    }

    const optimizedBuffer = await image
      .rotate()
      .resize(600, 600, {
        fit: "cover",
        position: "centre",
        withoutEnlargement: true,
      })
      .webp({
        quality: 85,
      })
      .toBuffer();

    console.log("Image optimized successfully:", {
      originalSize: buffer.length,
      optimizedSize: optimizedBuffer.length,
      format: "webp",
    });

    return optimizedBuffer;
  } catch (error) {
    console.error("Image optimization failed:", error);

    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError(
      "Invalid or corrupted image file",
      400
    );
  }
};

// ==========================================
// UPLOAD IMAGE TO CLOUDINARY
// ==========================================

const uploadToCloudinary = (
  buffer: Buffer,
  userId: string
): Promise<UploadApiResponse> => {
  return new Promise((resolve, reject) => {
    console.log("Starting Cloudinary upload:", {
      userId,
      imageSize: buffer.length,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    });

    const uploadStream =
      cloudinary.uploader.upload_stream(
        {
          resource_type: "image",

          public_id:
            `d5-connect/profile-images/${userId}`,

          overwrite: true,
          invalidate: true,
          format: "webp",
          timeout: 60000,
        },

        (
          error: UploadApiErrorResponse | undefined,
          result: UploadApiResponse | undefined
        ) => {
          if (error || !result) {
            console.error("Cloudinary upload failed:", {
              message: error?.message,
              httpCode: error?.http_code,
              name: error?.name,
            });

            return reject(
              new AppError(
                "Unable to upload profile image",
                502
              )
            );
          }

          console.log("Cloudinary upload successful:", {
            publicId: result.public_id,
            format: result.format,
            bytes: result.bytes,
          });

          resolve(result);
        }
      );

    // Handle Cloudinary stream errors

    uploadStream.on("error", (error) => {
      console.error("Cloudinary stream error:", {
        message: error.message,
        name: error.name,
      });

      reject(
        new AppError(
          "Unable to upload profile image",
          502
        )
      );
    });

    uploadStream.end(buffer);
  });
};

// ==========================================
// PROFILE IMAGE SERVICE
// ==========================================

export const profileImageService = {
  async uploadImage(
    userId: string,
    file: Express.Multer.File
  ) {
    // Validate uploaded file

    if (!file || !file.buffer?.length) {
      throw new AppError(
        "Please select a profile image",
        400
      );
    }

    console.log("Profile image received:", {
      mimeType: file.mimetype,
      size: file.size,
    });

    // Validate Cloudinary configuration

    if (
      !process.env.CLOUDINARY_CLOUD_NAME ||
      !process.env.CLOUDINARY_API_KEY ||
      !process.env.CLOUDINARY_API_SECRET
    ) {
      console.error(
        "Cloudinary environment variables are missing"
      );

      throw new AppError(
        "Image storage is not configured",
        503
      );
    }

    // Verify job seeker profile

    const existingProfile =
      await profileRepository.findByUserId(userId);

    if (!existingProfile) {
      throw new AppError(
        "Job seeker profile not found",
        404
      );
    }

    // Optimize image

    const optimizedImage = await optimizeImage(
      file.buffer
    );

    // Upload image to Cloudinary

    const uploadedImage = await uploadToCloudinary(
      optimizedImage,
      userId
    );

    // Save image URL in TiDB Cloud

    await profileRepository.updateProfileImage(
      userId,
      uploadedImage.secure_url
    );

    console.log(
      "Profile image URL saved successfully"
    );

    // Return complete updated profile

    return profileService.getProfile(userId);
  },
};

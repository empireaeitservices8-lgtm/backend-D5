import multer from "multer";
import { Request, Response, NextFunction } from "express";
import { AppError } from "../utils/AppError";
import {
  RESUME_MAX_SIZE_BYTES,
  VERIFICATION_DOC_MAX_SIZE_BYTES,
  CHAT_ATTACHMENT_MAX_SIZE_BYTES,
} from "../utils/storage";

const allowedMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

const allowedCredentialMimeTypes = [
  "application/pdf",
  "image/jpeg",
  "image/png",
];

const allowedChatAttachmentMimeTypes = new Map<string, string[]>([
  ["application/pdf", [".pdf"]],
  ["image/jpeg", [".jpg", ".jpeg"]],
  ["image/png", [".png"]],
  ["image/webp", [".webp"]],
  ["application/msword", [".doc"]],
  [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    [".docx"],
  ],
]);

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },

  fileFilter: (_req, file, callback) => {
    if (!allowedMimeTypes.includes(file.mimetype)) {
      return callback(
        new AppError(
          "Only JPG, PNG and WEBP images are allowed",
          400
        )
      );
    }

    callback(null, true);
  },
});

const resumeUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: RESUME_MAX_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    const isPdfMime = file.mimetype === "application/pdf";
    const isPdfExt = file.originalname.toLowerCase().endsWith(".pdf");

    if (!isPdfMime || !isPdfExt) {
      return callback(
        new AppError("Only PDF resume files are allowed", 400)
      );
    }

    callback(null, true);
  },
});

const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: VERIFICATION_DOC_MAX_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedCredentialMimeTypes.includes(file.mimetype)) {
      return callback(
        new AppError(
          "Only PDF, JPG and PNG documents are allowed",
          400
        )
      );
    }

    callback(null, true);
  },
});

const chatAttachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: CHAT_ATTACHMENT_MAX_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    const allowedExts = allowedChatAttachmentMimeTypes.get(file.mimetype);
    const lowerName = file.originalname.toLowerCase();
    if (!allowedExts || !allowedExts.some((ext) => lowerName.endsWith(ext))) {
      return callback(
        new AppError(
          "Only PDF, JPG, PNG, WEBP, DOC and DOCX attachments are allowed",
          400
        )
      );
    }
    callback(null, true);
  },
});

function wrapMulter(
  middleware: ReturnType<ReturnType<typeof multer>["single"]>,
  sizeMessage: string
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    middleware(req, res, (error) => {
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          return next(new AppError(sizeMessage, 400));
        }
        return next(new AppError(error.message, 400));
      }

      if (error) {
        return next(error);
      }

      next();
    });
  };
}

export const uploadProfileImage = wrapMulter(
  upload.single("image"),
  "Profile image must not exceed 5 MB"
);

export const uploadNetworkPostImage = wrapMulter(
  upload.single("image"),
  "Post image must not exceed 5 MB"
);

export const uploadNewsCoverImage = wrapMulter(
  upload.single("coverImage"),
  "News cover image must not exceed 5 MB"
);

export const uploadEventBannerImage = wrapMulter(
  upload.single("bannerImage"),
  "Event banner image must not exceed 5 MB"
);

export const uploadEmployerLogo = wrapMulter(
  upload.single("logo"),
  "Logo image must not exceed 5 MB"
);

export const uploadEmployerCover = wrapMulter(
  upload.single("coverImage"),
  "Cover image must not exceed 5 MB"
);

export const uploadResumeFile = wrapMulter(
  resumeUpload.single("resume"),
  "Resume file must not exceed 5 MB"
);

export const uploadVerificationDoc = wrapMulter(
  documentUpload.single("document"),
  "Verification document must not exceed 5 MB"
);

export const uploadChatAttachment = wrapMulter(
  chatAttachmentUpload.single("attachment"),
  "Attachment must not exceed 5 MB"
);
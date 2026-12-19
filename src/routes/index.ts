import { Router, type NextFunction, type Request, type Response } from "express";

import healthRoutes from "./health.routes";
import internalRoutes from "./internal.routes";
import authRoutes from "./auth.routes";
import publicRoutes from "./public.routes";
import memberNewsRoutes from "./memberNews.routes";
import {
  organizerEventsRouter,
  organizerCoursesRouter,
} from "./organizerEvent.routes";
import notificationRoutes from "./notification.routes";
import billingRoutes from "./billing.routes";
import supportRoutes from "./support.routes";

import profileRoutes from "./profile.routes";
import jobSeekerJobRoutes from "./jobSeekerJob.routes";
import jobSeekerOverviewRoutes from "./jobSeekerOverview.routes";
import portfolioRoutes from "./portfolio.routes";
import reviewRoutes from "./review.routes";
import resumeRoutes from "./resume.routes";
import savedJobRoutes from "./savedJob.routes";
import applicationRoutes from "./application.routes";
import credentialRoutes from "./credential.routes";
import jobSeekerInvitationRoutes from "./jobSeekerInvitation.routes";
import networkRoutes from "./network.routes";
import jobSeekerContentRoutes from "./jobSeekerContent.routes";
import messageRoutes from "./message.routes";

import jobRoutes from "./job.routes";
import employerOverviewRoutes from "./employerOverview.routes";
import employerProfileRoutes from "./employerProfile.routes";
import employerApplicationRoutes from "./employerApplication.routes";
import interviewRoutes from "./interview.routes";
import employerVerificationRoutes from "./employerVerification.routes";
import employerTalentRoutes from "./employerTalent.routes";

import adminRoutes from "./admin.routes";

const router = Router();

function noStorePrivateResponses(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader(
    "Cache-Control",
    "private, no-store, no-cache, must-revalidate"
  );
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Vary", "Cookie, Origin");
  next();
}

// HEALTH & PUBLIC
router.use("/health", healthRoutes);
router.use("/internal", noStorePrivateResponses, internalRoutes);
router.use("/public", publicRoutes);

// AUTHENTICATION, NOTIFICATIONS, BILLING & SUPPORT
router.use("/auth", noStorePrivateResponses, authRoutes);
router.use("/news", noStorePrivateResponses, memberNewsRoutes);
router.use("/notifications", noStorePrivateResponses, notificationRoutes);
router.use("/billing", noStorePrivateResponses, billingRoutes);
router.use("/support", noStorePrivateResponses, supportRoutes);
router.use("/reviews", noStorePrivateResponses, reviewRoutes);

// JOB SEEKER
router.use("/job-seeker/overview", noStorePrivateResponses, jobSeekerOverviewRoutes);
router.use("/job-seeker/profile", noStorePrivateResponses, profileRoutes);
router.use("/job-seeker/portfolio", noStorePrivateResponses, portfolioRoutes);
router.use("/job-seeker/jobs", noStorePrivateResponses, jobSeekerJobRoutes);
router.use("/job-seeker/resumes", noStorePrivateResponses, resumeRoutes);
router.use("/job-seeker/saved-jobs", noStorePrivateResponses, savedJobRoutes);
router.use("/job-seeker/applications", noStorePrivateResponses, applicationRoutes);
router.use("/job-seeker/credentials", noStorePrivateResponses, credentialRoutes);
router.use("/job-seeker/invitations", noStorePrivateResponses, jobSeekerInvitationRoutes);
router.use("/job-seeker/network", noStorePrivateResponses, networkRoutes);
router.use("/job-seeker/conversations", noStorePrivateResponses, messageRoutes);
router.use("/job-seeker", noStorePrivateResponses, jobSeekerContentRoutes);

// EMPLOYER
router.use("/employer", noStorePrivateResponses, employerOverviewRoutes);
router.use("/employer/profile", noStorePrivateResponses, employerProfileRoutes);
router.use("/employer/jobs", noStorePrivateResponses, jobRoutes);
router.use("/employer/applications", noStorePrivateResponses, employerApplicationRoutes);
router.use("/employer/interviews", noStorePrivateResponses, interviewRoutes);
router.use("/employer/verification", noStorePrivateResponses, employerVerificationRoutes);
router.use("/employer/events", noStorePrivateResponses, organizerEventsRouter);
router.use("/employer/courses", noStorePrivateResponses, organizerCoursesRouter);
router.use("/employer/conversations", noStorePrivateResponses, messageRoutes);
router.use("/employer", noStorePrivateResponses, employerTalentRoutes);

// ADMIN
router.use("/admin", noStorePrivateResponses, adminRoutes);

export default router;

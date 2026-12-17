import { Router } from "express";

import healthRoutes from "./health.routes";
import authRoutes from "./auth.routes";
import publicRoutes from "./public.routes";
import notificationRoutes from "./notification.routes";
import billingRoutes from "./billing.routes";
import supportRoutes from "./support.routes";

import profileRoutes from "./profile.routes";
import jobSeekerJobRoutes from "./jobSeekerJob.routes";
import jobSeekerOverviewRoutes from "./jobSeekerOverview.routes";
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

// HEALTH & PUBLIC
router.use("/health", healthRoutes);
router.use("/public", publicRoutes);

// AUTHENTICATION, NOTIFICATIONS, BILLING & SUPPORT
router.use("/auth", authRoutes);
router.use("/notifications", notificationRoutes);
router.use("/billing", billingRoutes);
router.use("/support", supportRoutes);

// JOB SEEKER
router.use("/job-seeker/overview", jobSeekerOverviewRoutes);
router.use("/job-seeker/profile", profileRoutes);
router.use("/job-seeker/jobs", jobSeekerJobRoutes);
router.use("/job-seeker/resumes", resumeRoutes);
router.use("/job-seeker/saved-jobs", savedJobRoutes);
router.use("/job-seeker/applications", applicationRoutes);
router.use("/job-seeker/credentials", credentialRoutes);
router.use("/job-seeker/invitations", jobSeekerInvitationRoutes);
router.use("/job-seeker/network", networkRoutes);
router.use("/job-seeker/conversations", messageRoutes);
router.use("/job-seeker", jobSeekerContentRoutes);

// EMPLOYER
router.use("/employer", employerOverviewRoutes);
router.use("/employer/profile", employerProfileRoutes);
router.use("/employer/jobs", jobRoutes);
router.use("/employer/applications", employerApplicationRoutes);
router.use("/employer/interviews", interviewRoutes);
router.use("/employer/verification", employerVerificationRoutes);
router.use("/employer/conversations", messageRoutes);
router.use("/employer", employerTalentRoutes);

// ADMIN
router.use("/admin", adminRoutes);

export default router;

import { Router } from "express";
import {
  getAdminOverview,
  listAdminUsers,
  getAdminUserDetails,
  updateAdminUserStatus,
  listAdminJobs,
  moderateAdminJob,
  approveAdminJob,
  rejectAdminJob,
  getAdminJobModerationLogs,
  listAdminApplications,
  listAdminCredentialQueue,
  reviewAdminCredential,
  downloadAdminCredential,
  listAdminEmployerVerifications,
  reviewAdminEmployerVerification,
  downloadAdminEmployerDoc,
  listAdminCategories,
  createAdminCategory,
  updateAdminCategory,
  deleteAdminCategory,
  listAdminEvents,
  createAdminEvent,
  updateAdminEvent,
  listAdminEventRegistrations,
  listAdminCourses,
  createAdminCourse,
  updateAdminCourse,
  completeAdminCourseEnrollment,
  listAdminNews,
  createAdminNews,
  updateAdminNews,
  listAdminPlans,
  createAdminPlan,
  updateAdminPlan,
  listAdminSubscriptions,
  updateAdminSubscriptionStatus,
  listAdminPayments,
  listAdminTickets,
  replyAdminTicket,
  updateAdminTicket,
  listAdminContent,
  saveAdminContent,
  listAdminSettings,
  saveAdminSetting,
  listAdminAuditLogs,
  getAdminReports,
  listAdminUserReports,
  reviewAdminUserReport,
  listAdminReviews,
  moderateAdminReview,
  resolveAdminReviewReport,
  listAdminNetworkGroups,
  createAdminNetworkGroup,
  updateAdminNetworkGroup,
  listAdminNetworkReports,
  moderateAdminNetworkPost,
  moderateAdminNetworkComment,
  resolveAdminNetworkReport,
} from "../controllers/admin.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("ADMIN"));
router.use(csrfProtection);

router.get("/overview", getAdminOverview);

// Users
router.get("/users", listAdminUsers);
router.get("/users/:id", getAdminUserDetails);
router.patch("/users/:id/status", updateAdminUserStatus);

// Jobs & Applications
router.get("/jobs", listAdminJobs);
router.post("/jobs/:id/approve", approveAdminJob);
router.post("/jobs/:id/reject", rejectAdminJob);
router.get("/jobs/:id/moderation-logs", getAdminJobModerationLogs);
router.patch("/jobs/:id/moderate", moderateAdminJob);
router.get("/applications", listAdminApplications);

// Verifications
router.get("/credentials", listAdminCredentialQueue);
router.get("/credentials/:id/download", downloadAdminCredential);
router.patch("/credentials/:id/review", reviewAdminCredential);

router.get("/employer-verifications", listAdminEmployerVerifications);
router.get("/employer-verifications/:id/download", downloadAdminEmployerDoc);
router.patch("/employer-verifications/:id/review", reviewAdminEmployerVerification);

// Categories
router.get("/categories", listAdminCategories);
router.post("/categories", createAdminCategory);
router.patch("/categories/:id", updateAdminCategory);
router.delete("/categories/:id", deleteAdminCategory);

// Events, Courses & News
router.get("/events", listAdminEvents);
router.post("/events", createAdminEvent);
router.patch("/events/:id", updateAdminEvent);
router.get("/events/:id/registrations", listAdminEventRegistrations);

router.get("/courses", listAdminCourses);
router.post("/courses", createAdminCourse);
router.patch("/courses/:id", updateAdminCourse);
router.patch("/course-enrollments/:id/complete", completeAdminCourseEnrollment);

router.get("/news", listAdminNews);
router.post("/news", createAdminNews);
router.patch("/news/:id", updateAdminNews);

// Membership & Payments
router.get("/plans", listAdminPlans);
router.post("/plans", createAdminPlan);
router.patch("/plans/:id", updateAdminPlan);
router.get("/subscriptions", listAdminSubscriptions);
router.patch("/subscriptions/:id/status", updateAdminSubscriptionStatus);
router.get("/payments", listAdminPayments);

// Support Tickets
router.get("/tickets", listAdminTickets);
router.post("/tickets/:id/messages", replyAdminTicket);
router.patch("/tickets/:id", updateAdminTicket);

// Content, Settings, Audit & Reports
router.get("/content", listAdminContent);
router.put("/content", saveAdminContent);
router.get("/settings", listAdminSettings);
router.put("/settings", saveAdminSetting);
router.get("/audit-logs", listAdminAuditLogs);
router.get("/reports", getAdminReports);
router.get("/user-reports", listAdminUserReports);
router.patch("/user-reports/:id", reviewAdminUserReport);
router.get("/reviews", listAdminReviews);
router.patch("/reviews/:id/moderate", moderateAdminReview);
router.patch("/review-reports/:id", resolveAdminReviewReport);
router.get("/network/groups", listAdminNetworkGroups);
router.post("/network/groups", createAdminNetworkGroup);
router.patch("/network/groups/:id", updateAdminNetworkGroup);
router.get("/network/reports", listAdminNetworkReports);
router.patch("/network/posts/:id/moderate", moderateAdminNetworkPost);
router.patch("/network/comments/:id/moderate", moderateAdminNetworkComment);
router.patch("/network/reports/:id", resolveAdminNetworkReport);

export default router;


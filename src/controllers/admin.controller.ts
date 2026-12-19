import type { Request, Response, NextFunction } from "express";
import { adminService } from "../services/admin.service";
import { reviewService } from "../services/review.service";
import { networkFeedGroupService } from "../services/networkFeedGroup.service";
import { credentialService } from "../services/credential.service";
import { employerVerificationService } from "../services/employerVerification.service";
import { supportService } from "../services/support.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";
import { streamPrivateFile } from "../utils/storage";

export const getAdminOverview = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.getOverview();
    sendSuccess(res, "Admin overview retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminUsers = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listUsers({
      role: typeof req.query.role === "string" ? req.query.role : undefined,
      status:
        typeof req.query.status === "string" ? req.query.status : undefined,
      search:
        typeof req.query.search === "string" ? req.query.search : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Users retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getAdminUserDetails = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "User ID");
    const data = await adminService.getUserById(id);
    sendSuccess(res, "User details retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const updateAdminUserStatus = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "User ID");
    const data = await adminService.updateUserStatus(admin.id, id, req.body);
    sendSuccess(res, "User status updated", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listJobs({
      status:
        typeof req.query.status === "string" ? req.query.status : undefined,
      search:
        typeof req.query.search === "string" ? req.query.search : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Jobs retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const moderateAdminJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Job ID");
    const data = await adminService.moderateJob(admin.id, id, req.body);
    sendSuccess(res, "Job moderated successfully", data);
  } catch (error) {
    next(error);
  }
};

export const approveAdminJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Job ID");
    const data = await adminService.approveJob(admin.id, id, req.body);
    sendSuccess(res, "Job approved and published successfully", data);
  } catch (error) {
    next(error);
  }
};

export const rejectAdminJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Job ID");
    const data = await adminService.rejectJob(admin.id, id, req.body);
    sendSuccess(res, "Job submission rejected", data);
  } catch (error) {
    next(error);
  }
};

export const getAdminJobModerationLogs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Job ID");
    const data = await adminService.getJobModerationLogs(id);
    sendSuccess(res, "Job moderation logs retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminApplications = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listApplicationsOverview({
      status:
        typeof req.query.status === "string" ? req.query.status : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Applications retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminCredentialQueue = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await credentialService.listQueueForAdmin(req.query);
    sendSuccess(res, "Credential verification queue retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const reviewAdminCredential = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Credential ID");
    const data = await credentialService.reviewCredentialByAdmin(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Credential reviewed successfully", data);
  } catch (error) {
    next(error);
  }
};

export const downloadAdminCredential = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Credential ID");
    const doc = await credentialService.getDownloadForAdmin(id);
    await streamPrivateFile(res, {
      storagePath: doc.storagePath,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      inline: req.query.preview === "true",
      missingMessage:
        "Credential document is unavailable on the server. Please request the candidate to re-upload the document.",
    });
  } catch (error) {
    next(error);
  }
};

export const listAdminEmployerVerifications = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await employerVerificationService.listQueueForAdmin({
      status:
        typeof req.query.status === "string" ? req.query.status : undefined,
      search:
        typeof req.query.search === "string" ? req.query.search : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Employer verification queue retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const reviewAdminEmployerVerification = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Document ID");
    const data = await employerVerificationService.reviewByAdmin(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Employer verification reviewed", data);
  } catch (error) {
    next(error);
  }
};

export const downloadAdminEmployerDoc = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Document ID");
    const doc = await employerVerificationService.getDownloadForAdmin(id);
    await streamPrivateFile(res, {
      storagePath: doc.storagePath,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      inline: req.query.preview === "true",
      missingMessage:
        "Credential document is unavailable on the server. Please request the candidate to re-upload the document.",
    });
  } catch (error) {
    next(error);
  }
};

export const listAdminCategories = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const kind =
      typeof req.query.kind === "string" ? req.query.kind : undefined;
    const data = await adminService.listCategories(kind);
    sendSuccess(res, "Categories retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createAdminCategory = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await adminService.createCategory(admin.id, req.body);
    sendSuccess(res, "Category created", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateAdminCategory = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Category ID");
    const data = await adminService.updateCategory(admin.id, id, req.body);
    sendSuccess(res, "Category updated", data);
  } catch (error) {
    next(error);
  }
};

export const deleteAdminCategory = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Category ID");
    await adminService.deleteCategory(admin.id, id);
    sendSuccess(res, "Category deleted", null);
  } catch (error) {
    next(error);
  }
};

export const listAdminEvents = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listEvents();
    sendSuccess(res, "Events retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createAdminEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await adminService.createEvent(admin.id, req.body);
    sendSuccess(res, "Event created", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateAdminEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const data = await adminService.updateEvent(admin.id, id, req.body);
    sendSuccess(res, "Event updated", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminEventRegistrations = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Event ID");
    const data = await adminService.listEventRegistrations(id);
    sendSuccess(res, "Event registrations retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const approveAdminEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const data = await adminService.approveEvent(admin.id, id, req.body);
    sendSuccess(res, "Event approved and published", data);
  } catch (error) {
    next(error);
  }
};

export const rejectAdminEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const reason =
      typeof req.body?.reason === "string" ? req.body.reason : "";
    const data = await adminService.rejectEvent(admin.id, id, reason);
    sendSuccess(res, "Event rejected", data);
  } catch (error) {
    next(error);
  }
};

export const cancelAdminEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const reason =
      typeof req.body?.reason === "string" ? req.body.reason : undefined;
    const data = await adminService.cancelEventByAdmin(admin.id, id, reason);
    sendSuccess(res, "Event cancelled", data);
  } catch (error) {
    next(error);
  }
};

export const archiveAdminEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const data = await adminService.archiveEvent(admin.id, id);
    sendSuccess(res, "Event archived", data);
  } catch (error) {
    next(error);
  }
};

export const markAdminEventAttendance = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const eventId = getParamId(req, "id", "Event ID");
    const registrationId = getParamId(req, "registrationId", "Registration ID");
    const data = await adminService.markEventRegistrationAttended(
      admin.id,
      eventId,
      registrationId
    );
    sendSuccess(res, "Event attendance confirmed", data);
  } catch (error) {
    next(error);
  }
};

export const dispatchAdminEventReminders = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await adminService.sendUpcomingEventReminders(admin.id);
    sendSuccess(res, "Upcoming event reminders processed", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminCourses = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listCourses();
    sendSuccess(res, "Courses retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createAdminCourse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await adminService.createCourse(admin.id, req.body);
    sendSuccess(res, "Course created", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateAdminCourse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Course ID");
    const data = await adminService.updateCourse(admin.id, id, req.body);
    sendSuccess(res, "Course updated", data);
  } catch (error) {
    next(error);
  }
};

export const completeAdminCourseEnrollment = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Enrollment ID");
    const data = await adminService.markCourseEnrollmentCompleted(admin.id, id);
    sendSuccess(res, "Course enrollment marked as completed", data);
  } catch (error) {
    next(error);
  }
};

export const approveAdminCourse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Course ID");
    const data = await adminService.approveCourse(admin.id, id, req.body);
    sendSuccess(res, "Course approved and published", data);
  } catch (error) {
    next(error);
  }
};

export const rejectAdminCourse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Course ID");
    const reason =
      typeof req.body?.reason === "string" ? req.body.reason : "";
    const data = await adminService.rejectCourse(admin.id, id, reason);
    sendSuccess(res, "Course rejected", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminNews = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listNews();
    sendSuccess(res, "News articles retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createAdminNews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await adminService.createNews(admin.id, req.body);
    sendSuccess(res, "Article created", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateAdminNews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Article ID");
    const data = await adminService.updateNews(admin.id, id, req.body);
    sendSuccess(res, "Article updated", data);
  } catch (error) {
    next(error);
  }
};

export const approveAdminNews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Article ID");
    const data = await adminService.approveNews(admin.id, id, req.body);
    sendSuccess(res, "News article approved", data);
  } catch (error) {
    next(error);
  }
};

export const rejectAdminNews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Article ID");
    const reason =
      typeof req.body?.reason === "string" ? req.body.reason : "";
    const data = await adminService.rejectNews(admin.id, id, reason);
    sendSuccess(res, "News article rejected", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminPlans = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listPlans();
    sendSuccess(res, "Membership plans retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createAdminPlan = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await adminService.createPlan(admin.id, req.body);
    sendSuccess(res, "Membership plan created", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateAdminPlan = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Plan ID");
    const data = await adminService.updatePlan(admin.id, id, req.body);
    sendSuccess(res, "Membership plan updated", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminSubscriptions = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listSubscriptions();
    sendSuccess(res, "Subscriptions retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const updateAdminSubscriptionStatus = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Subscription ID");
    const data = await adminService.updateSubscriptionStatus(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Subscription status updated", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminPayments = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listPayments();
    sendSuccess(res, "Payments retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminTickets = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await supportService.listAdminTickets({
      status:
        typeof req.query.status === "string" ? req.query.status : undefined,
      search:
        typeof req.query.search === "string" ? req.query.search : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Support tickets retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const replyAdminTicket = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Ticket ID");
    const data = await supportService.adminReplyTicket(admin.id, id, req.body);
    sendSuccess(res, "Reply posted", data);
  } catch (error) {
    next(error);
  }
};

export const updateAdminTicket = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Ticket ID");
    const data = await supportService.adminUpdateTicket(admin.id, id, req.body);
    sendSuccess(res, "Support ticket updated", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminContent = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listContentSections();
    sendSuccess(res, "Content sections retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const saveAdminContent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await adminService.upsertContentSection(admin.id, req.body);
    sendSuccess(res, "Content section saved", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminSettings = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listPlatformSettings();
    sendSuccess(res, "Platform settings retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const saveAdminSetting = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await adminService.upsertPlatformSetting(admin.id, req.body);
    sendSuccess(res, "Platform setting saved", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminAuditLogs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listAuditLogs({
      entityType:
        typeof req.query.entityType === "string"
          ? req.query.entityType
          : undefined,
      search:
        typeof req.query.search === "string"
          ? req.query.search
          : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 30,
    });
    sendSuccess(res, "Audit logs retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getAdminReports = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.getReports({
      from: typeof req.query.from === "string" ? req.query.from : undefined,
      to: typeof req.query.to === "string" ? req.query.to : undefined,
    });

    if (req.query.format === "csv") {
      const lines = ["Category,Metric,Value"];
      const pushGroup = (cat: string, obj: Record<string, number>) => {
        for (const [k, v] of Object.entries(obj)) {
          lines.push(`${cat},${k},${v}`);
        }
      };
      pushGroup("UsersByRole", data.usersByRole);
      pushGroup("JobsByStatus", data.jobsByStatus);
      pushGroup("ApplicationsByStatus", data.applicationsByStatus);
      pushGroup("VerificationsByStatus", data.verificationsByStatus);
      pushGroup("SubscriptionsByStatus", data.subscriptionsByStatus);
      lines.push(
        `Payments,ConfirmedCount,${data.confirmedPayments.count}`,
        `Payments,ConfirmedTotalAmount,${data.confirmedPayments.totalAmount}`
      );

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="d5-connect-report.csv"'
      );
      res.status(200).send(lines.join("\n"));
      return;
    }

    sendSuccess(res, "Reports retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminUserReports = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await adminService.listUserReports({
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "User moderation reports retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const reviewAdminUserReport = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Report ID");
    const data = await adminService.reviewUserReport(admin.id, id, req.body);
    sendSuccess(res, "User report updated", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminReviews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await reviewService.listReviewsForAdmin({
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Reviews retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const moderateAdminReview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Review ID");
    const data = await reviewService.moderateReviewByAdmin(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Review moderated successfully", data);
  } catch (error) {
    next(error);
  }
};

export const resolveAdminReviewReport = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Review report ID");
    const data = await reviewService.reviewReportByAdmin(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Review report resolved", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminNetworkGroups = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await networkFeedGroupService.listAdminGroups();
    sendSuccess(res, "Network groups retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createAdminNetworkGroup = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const data = await networkFeedGroupService.createAdminGroup(admin.id, req.body);
    sendSuccess(res, "Network group created", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateAdminNetworkGroup = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Group ID");
    const data = await networkFeedGroupService.updateAdminGroup(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Network group updated", data);
  } catch (error) {
    next(error);
  }
};

export const listAdminNetworkReports = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await networkFeedGroupService.listAdminNetworkReports({
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Network reports retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const moderateAdminNetworkPost = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Post ID");
    const data = await networkFeedGroupService.moderatePostByAdmin(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Network post moderated", data);
  } catch (error) {
    next(error);
  }
};

export const moderateAdminNetworkComment = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Comment ID");
    const data = await networkFeedGroupService.moderateCommentByAdmin(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Network comment moderated", data);
  } catch (error) {
    next(error);
  }
};

export const resolveAdminNetworkReport = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const admin = getAuthUser(req);
    const id = getParamId(req, "id", "Report ID");
    const data = await networkFeedGroupService.resolveReportByAdmin(
      admin.id,
      id,
      req.body
    );
    sendSuccess(res, "Network report resolved", data);
  } catch (error) {
    next(error);
  }
};


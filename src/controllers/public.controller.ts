import type { Request, Response, NextFunction } from "express";
import { createHash } from "node:crypto";
import { env } from "../config/env";
import { authService } from "../services/auth.service";
import { contentService } from "../services/content.service";
import { jobSeekerJobService } from "../services/jobSeekerJob.service";
import { billingService } from "../services/billing.service";
import { supportService } from "../services/support.service";
import { sendSuccess } from "../utils/apiResponse";
import { getParamId } from "../utils/requestHelpers";

async function resolveOptionalUserId(req: Request): Promise<string | undefined> {
  const token = req.cookies?.[env.COOKIE_NAME];
  if (typeof token !== "string" || !token) return undefined;
  try {
    const user = await authService.validateSession(token);
    return user.id;
  } catch {
    return undefined;
  }
}

export const getPublicHome = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await contentService.getPublicHomeData();
    sendSuccess(res, "Public home data retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await jobSeekerJobService.getJobs(req.query);
    sendSuccess(res, "Published jobs retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getPublicJobById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Job ID");
    const data = await jobSeekerJobService.getJobById(id);
    sendSuccess(res, "Job details retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicEmployers = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await contentService.listPublicEmployers(req.query);
    sendSuccess(res, "Employers retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getPublicEmployerById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Employer ID");
    const data = await contentService.getPublicEmployerById(id);
    sendSuccess(res, "Employer details retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicProfessionals = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await contentService.listPublicProfessionals(req.query);
    sendSuccess(res, "Professionals retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getPublicProfessionalById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Professional ID");
    const data = await contentService.getPublicProfessionalById(id);
    sendSuccess(res, "Professional details retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicEvents = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await contentService.listPublishedEvents(req.query);
    sendSuccess(res, "Events retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getPublicEventById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Event ID");
    const data = await contentService.getPublishedEventById(id);
    sendSuccess(res, "Event details retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicCourses = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await contentService.listPublishedCourses(req.query);
    sendSuccess(res, "Courses retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getPublicCourseById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const id = getParamId(req, "id", "Course ID");
    const data = await contentService.getPublishedCourseById(id);
    sendSuccess(res, "Course details retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicNews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const viewerUserId = await resolveOptionalUserId(req);
    const data = await contentService.listPublishedNews(req.query, viewerUserId);
    sendSuccess(res, "News articles retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getPublicNewsBySlug = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const slug = getParamId(req, "slug", "Article slug");
    const viewerUserId = await resolveOptionalUserId(req);
    const rawKey = viewerUserId
      ? `user:${viewerUserId}`
      : `anon:${createHash("sha256")
          .update(`${req.ip || ""}|${req.headers["user-agent"] || ""}`)
          .digest("hex")
          .slice(0, 40)}`;
    const data = await contentService.getPublishedNewsBySlug(
      slug,
      rawKey,
      viewerUserId
    );
    sendSuccess(res, "News article retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicPlans = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const audience =
      req.query.audience === "JOB_SEEKER" || req.query.audience === "EMPLOYER"
        ? req.query.audience
        : undefined;
    const data = await billingService.listActivePlans(audience);
    sendSuccess(res, "Membership plans retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicCategories = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const kind =
      typeof req.query.kind === "string" ? req.query.kind : undefined;
    const data = await contentService.listPublicMasterCategories(kind);
    sendSuccess(res, "Categories retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listPublicContent = async (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = await contentService.listPublicContentSections();
    sendSuccess(res, "Content sections retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const submitContactEnquiry = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const ticket = await supportService.submitPublicContact(req.body);
    sendSuccess(
      res,
      "Your enquiry has been submitted. Our support team will respond shortly.",
      { id: ticket.id, subject: ticket.subject, status: ticket.status },
      201
    );
  } catch (error) {
    next(error);
  }
};


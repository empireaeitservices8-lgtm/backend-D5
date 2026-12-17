import type { Request, Response, NextFunction } from "express";
import { contentService } from "../services/content.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const listJobSeekerEvents = async (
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

export const getJobSeekerEventDetails = async (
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

export const getJobSeekerEventsSummary = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await contentService.getEventRegistrationSummary(user.id);
    sendSuccess(res, "Events summary retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const registerForEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await contentService.registerForEvent(user.id, req.body);
    sendSuccess(res, "Event registration confirmed", data, 201);
  } catch (error) {
    next(error);
  }
};

export const listMyEventRegistrations = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await contentService.listMyEventRegistrations(user.id, {
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Event registrations retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const cancelEventRegistration = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Registration ID");
    const data = await contentService.cancelEventRegistration(user.id, id);
    sendSuccess(res, "Registration cancelled", data);
  } catch (error) {
    next(error);
  }
};

export const listEventCertificates = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await contentService.listEventCertificates(user.id);
    sendSuccess(res, "Certificates retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listJobSeekerCourses = async (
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

export const enrollInCourse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await contentService.enrollInCourse(user.id, req.body);
    sendSuccess(res, "Course enrollment confirmed", data, 201);
  } catch (error) {
    next(error);
  }
};

export const listMyCourseEnrollments = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await contentService.listMyCourseEnrollments(user.id);
    sendSuccess(res, "Course enrollments retrieved", data);
  } catch (error) {
    next(error);
  }
};


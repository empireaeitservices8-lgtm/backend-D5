import type { Request, Response, NextFunction } from "express";
import { organizerEventService } from "../services/organizerEvent.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const listOrganizerEvents = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await organizerEventService.listMyEvents(user.id);
    sendSuccess(res, "Organizer events retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createOrganizerEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await organizerEventService.createEventSubmission(
      user.id,
      req.body,
      req.file
    );
    sendSuccess(res, "Event submission saved", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateOrganizerEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const data = await organizerEventService.updateEventSubmission(
      user.id,
      id,
      req.body,
      req.file
    );
    sendSuccess(res, "Event submission updated", data);
  } catch (error) {
    next(error);
  }
};

export const submitOrganizerEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const data = await organizerEventService.submitEventForApproval(user.id, id);
    sendSuccess(res, "Event submitted for Admin approval", data);
  } catch (error) {
    next(error);
  }
};

export const cancelOrganizerEvent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const reason =
      typeof req.body?.reason === "string" ? req.body.reason : undefined;
    const data = await organizerEventService.cancelMyEvent(user.id, id, reason);
    sendSuccess(res, "Event cancelled", data);
  } catch (error) {
    next(error);
  }
};

export const listOrganizerEventRegistrations = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Event ID");
    const data = await organizerEventService.listMyEventRegistrations(user.id, id);
    sendSuccess(res, "Event registrations retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listOrganizerCourses = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await organizerEventService.listMyCourses(user.id);
    sendSuccess(res, "Organizer courses retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createOrganizerCourse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await organizerEventService.createCourseSubmission(
      user.id,
      req.body,
      req.file
    );
    sendSuccess(res, "Course submission saved", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateOrganizerCourse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Course ID");
    const data = await organizerEventService.updateCourseSubmission(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Course submission updated", data);
  } catch (error) {
    next(error);
  }
};

export const submitOrganizerCourse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Course ID");
    const data = await organizerEventService.submitCourseForApproval(user.id, id);
    sendSuccess(res, "Course submitted for Admin approval", data);
  } catch (error) {
    next(error);
  }
};


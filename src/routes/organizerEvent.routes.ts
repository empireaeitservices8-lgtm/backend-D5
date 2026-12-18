import { Router } from "express";
import {
  listOrganizerEvents,
  createOrganizerEvent,
  updateOrganizerEvent,
  submitOrganizerEvent,
  cancelOrganizerEvent,
  listOrganizerEventRegistrations,
  listOrganizerCourses,
  createOrganizerCourse,
  updateOrganizerCourse,
  submitOrganizerCourse,
} from "../controllers/organizerEvent.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";
import { uploadEventBannerImage } from "../middleware/upload.middleware";

export const organizerEventsRouter = Router();
organizerEventsRouter.use(authenticate);
organizerEventsRouter.use(authorize("EMPLOYER"));
organizerEventsRouter.use(csrfProtection);

organizerEventsRouter.get("/", listOrganizerEvents);
organizerEventsRouter.post("/", uploadEventBannerImage, createOrganizerEvent);
organizerEventsRouter.patch("/:id", uploadEventBannerImage, updateOrganizerEvent);
organizerEventsRouter.post("/:id/submit", submitOrganizerEvent);
organizerEventsRouter.post("/:id/cancel", cancelOrganizerEvent);
organizerEventsRouter.get("/:id/registrations", listOrganizerEventRegistrations);

export const organizerCoursesRouter = Router();
organizerCoursesRouter.use(authenticate);
organizerCoursesRouter.use(authorize("EMPLOYER"));
organizerCoursesRouter.use(csrfProtection);

organizerCoursesRouter.get("/", listOrganizerCourses);
organizerCoursesRouter.post("/", uploadEventBannerImage, createOrganizerCourse);
organizerCoursesRouter.patch("/:id", updateOrganizerCourse);
organizerCoursesRouter.post("/:id/submit", submitOrganizerCourse);


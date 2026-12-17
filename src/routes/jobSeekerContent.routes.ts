import { Router } from "express";
import {
  listJobSeekerEvents,
  getJobSeekerEventDetails,
  getJobSeekerEventsSummary,
  registerForEvent,
  listMyEventRegistrations,
  cancelEventRegistration,
  listEventCertificates,
  listJobSeekerCourses,
  enrollInCourse,
  listMyCourseEnrollments,
} from "../controllers/jobSeekerContent.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/events", listJobSeekerEvents);
router.get("/events/summary", getJobSeekerEventsSummary);
router.get("/events/:id", getJobSeekerEventDetails);
router.post("/event-registrations", registerForEvent);
router.get("/event-registrations", listMyEventRegistrations);
router.patch("/event-registrations/:id/cancel", cancelEventRegistration);
router.get("/event-certificates", listEventCertificates);

router.get("/courses", listJobSeekerCourses);
router.post("/course-enrollments", enrollInCourse);
router.get("/course-enrollments", listMyCourseEnrollments);

export default router;


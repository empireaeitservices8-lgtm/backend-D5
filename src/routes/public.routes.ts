import { Router } from "express";
import {
  getPublicHome,
  listPublicJobs,
  getPublicJobById,
  listPublicEmployers,
  getPublicEmployerById,
  listPublicProfessionals,
  getPublicProfessionalById,
  listPublicEvents,
  getPublicEventById,
  listPublicCourses,
  getPublicCourseById,
  listPublicNews,
  getPublicNewsBySlug,
  listPublicPlans,
  listPublicCategories,
  listPublicContent,
  submitContactEnquiry,
} from "../controllers/public.controller";

const router = Router();

router.get("/home", getPublicHome);
router.get("/jobs", listPublicJobs);
router.get("/jobs/:id", getPublicJobById);
router.get("/employers", listPublicEmployers);
router.get("/employers/:id", getPublicEmployerById);
router.get("/professionals", listPublicProfessionals);
router.get("/professionals/:id", getPublicProfessionalById);
router.get("/events", listPublicEvents);
router.get("/events/:id", getPublicEventById);
router.get("/courses", listPublicCourses);
router.get("/courses/:id", getPublicCourseById);
router.get("/news", listPublicNews);
router.get("/news/:slug", getPublicNewsBySlug);
router.get("/plans", listPublicPlans);
router.get("/categories", listPublicCategories);
router.get("/content", listPublicContent);
router.post("/contact", submitContactEnquiry);

export default router;


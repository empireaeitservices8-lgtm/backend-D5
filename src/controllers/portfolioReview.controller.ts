import type { Request, Response, NextFunction } from "express";
import { portfolioService } from "../services/portfolio.service";
import { reviewService } from "../services/review.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const getMyPortfolio = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await portfolioService.getMyPortfolio(user.id);
    sendSuccess(res, "Portfolio retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};

export const createPortfolioItem = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await portfolioService.createPortfolioItem(user.id, req.body);
    sendSuccess(res, "Portfolio item created successfully", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updatePortfolioItem = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Portfolio item ID");
    const data = await portfolioService.updatePortfolioItem(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Portfolio item updated successfully", data);
  } catch (error) {
    next(error);
  }
};

export const deletePortfolioItem = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Portfolio item ID");
    await portfolioService.deletePortfolioItem(user.id, id);
    sendSuccess(res, "Portfolio item deleted successfully", null);
  } catch (error) {
    next(error);
  }
};

export const publishPortfolio = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await portfolioService.setPublishStatus(user.id, req.body);
    sendSuccess(res, "Portfolio visibility updated successfully", data);
  } catch (error) {
    next(error);
  }
};

export const listEmployerReviews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await reviewService.listEmployerReviews(user.id);
    sendSuccess(res, "Reviews retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};

export const createEmployerReview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await reviewService.createEmployerReview(user.id, req.body);
    sendSuccess(res, "Review submitted successfully", data, 201);
  } catch (error) {
    next(error);
  }
};

export const reportPublicReview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Review ID");
    const data = await reviewService.reportReview(user.id, id, req.body);
    sendSuccess(res, "Review reported for moderation", data, 201);
  } catch (error) {
    next(error);
  }
};


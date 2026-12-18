import type { Request, Response, NextFunction } from "express";
import { memberNewsService } from "../services/memberNews.service";
import { contentService } from "../services/content.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const listMemberPublishedNews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await contentService.listPublishedNews(req.query, user.id);
    sendSuccess(res, "News articles retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listMyNewsSubmissions = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await memberNewsService.listMySubmissions(user.id);
    sendSuccess(res, "Your news submissions retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createMemberNewsSubmission = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await memberNewsService.createSubmission(
      user.id,
      req.body,
      req.file
    );
    sendSuccess(res, "News article saved", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateMemberNewsSubmission = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Article ID");
    const data = await memberNewsService.updateSubmission(
      user.id,
      id,
      req.body,
      req.file
    );
    sendSuccess(res, "News article updated", data);
  } catch (error) {
    next(error);
  }
};

export const submitMemberNewsForApproval = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Article ID");
    const data = await memberNewsService.submitForApproval(user.id, id);
    sendSuccess(res, "News article submitted for editorial approval", data);
  } catch (error) {
    next(error);
  }
};

export const listNewsBookmarks = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await memberNewsService.listBookmarks(user.id, {
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, "Saved articles retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const bookmarkNewsArticle = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Article ID");
    const data = await memberNewsService.bookmarkArticle(user.id, id);
    sendSuccess(res, "Article saved to bookmarks", data, 201);
  } catch (error) {
    next(error);
  }
};

export const removeNewsBookmark = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Article ID");
    const data = await memberNewsService.removeBookmark(user.id, id);
    sendSuccess(res, "Bookmark removed", data);
  } catch (error) {
    next(error);
  }
};


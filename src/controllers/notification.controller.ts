import type { Request, Response, NextFunction } from "express";
import { notificationService } from "../services/notification.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const listNotifications = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await notificationService.listNotifications(
      user.id,
      req.query
    );
    sendSuccess(res, "Notifications retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getUnreadCount = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await notificationService.getUnreadCount(user.id);
    sendSuccess(res, "Unread count retrieved", result);
  } catch (error) {
    next(error);
  }
};

export const markNotificationRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Notification ID");
    const result = await notificationService.markAsRead(user.id, id);
    sendSuccess(res, "Notification marked as read", result);
  } catch (error) {
    next(error);
  }
};

export const markAllNotificationsRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await notificationService.markAllAsRead(user.id);
    sendSuccess(res, "All notifications marked as read", result);
  } catch (error) {
    next(error);
  }
};

export const getNotificationPreferences = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await notificationService.getPreferences(user.id);
    sendSuccess(res, "Notification preferences retrieved", result);
  } catch (error) {
    next(error);
  }
};

export const updateNotificationPreferences = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await notificationService.updatePreferences(
      user.id,
      req.body
    );
    sendSuccess(res, "Notification preferences updated", result);
  } catch (error) {
    next(error);
  }
};


import type { Request, Response, NextFunction } from "express";
import { messageService } from "../services/message.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";
import { streamPrivateFile } from "../utils/storage";

export const listConversations = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await messageService.listConversations(user.id, req.query);
    sendSuccess(res, "Conversations retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getMessageSummary = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await messageService.getSummary(user.id);
    sendSuccess(res, "Message summary retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createConversation = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await messageService.createOrGetConversation(
      user.id,
      req.body
    );
    sendSuccess(res, "Conversation ready", data, 201);
  } catch (error) {
    next(error);
  }
};

export const getConversationDetails = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Conversation ID");
    const data = await messageService.getConversationDetails(user.id, id);
    sendSuccess(res, "Conversation retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getConversationMessages = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Conversation ID");
    const data = await messageService.getMessages(user.id, id, req.query);
    sendSuccess(res, "Messages retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const sendConversationMessage = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Conversation ID");
    const data = await messageService.sendMessage(
      user.id,
      id,
      req.body,
      req.file
    );
    sendSuccess(res, "Message sent", data, 201);
  } catch (error) {
    next(error);
  }
};

export const downloadMessageAttachment = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const conversationId = getParamId(req, "id", "Conversation ID");
    const messageId = getParamId(req, "messageId", "Message ID");
    const info = await messageService.getAttachmentStreamInfo(
      user.id,
      conversationId,
      messageId
    );
    await streamPrivateFile(res, {
      storagePath: info.storagePath,
      fileName: info.fileName,
      mimeType: info.mimeType,
      inline: req.query.inline === "true",
      missingMessage: "Attachment file is no longer available on the server.",
    });
  } catch (error) {
    next(error);
  }
};

export const markConversationRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Conversation ID");
    await messageService.markAsRead(user.id, id);
    sendSuccess(res, "Conversation marked as read", null);
  } catch (error) {
    next(error);
  }
};

export const checkEmployerMessagingEligibility = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const employerId = getParamId(req, "employerId", "Employer ID");
    const data = await messageService.checkEmployerMessagingEligibility(
      user.id,
      employerId
    );
    sendSuccess(res, "Employer messaging eligibility checked", data);
  } catch (error) {
    next(error);
  }
};

export const listShortlistedCandidatesForMessages = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await messageService.listShortlistedCandidates(
      user.id,
      req.query
    );
    sendSuccess(res, "Shortlisted candidates retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const markAllConversationsRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    await messageService.markAllAsRead(user.id);
    sendSuccess(res, "All conversations marked as read", null);
  } catch (error) {
    next(error);
  }
};

export const blockConversationParticipant = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Conversation ID");
    const data = await messageService.blockParticipant(user.id, id);
    sendSuccess(res, "Participant blocked successfully", data);
  } catch (error) {
    next(error);
  }
};

export const unblockConversationParticipant = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Conversation ID");
    const data = await messageService.unblockParticipant(user.id, id);
    sendSuccess(res, "Participant unblocked successfully", data);
  } catch (error) {
    next(error);
  }
};

export const reportConversationParticipant = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Conversation ID");
    const data = await messageService.reportParticipant(user.id, id, req.body);
    sendSuccess(res, "Report submitted for moderation review", data, 201);
  } catch (error) {
    next(error);
  }
};


import type { Request, Response, NextFunction } from "express";
import { supportService } from "../services/support.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const createSupportTicket = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const ticket = await supportService.createTicket(user.id, req.body);
    sendSuccess(res, "Support ticket created", ticket, 201);
  } catch (error) {
    next(error);
  }
};

export const listMySupportTickets = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const tickets = await supportService.listUserTickets(user.id);
    sendSuccess(res, "Support tickets retrieved", tickets);
  } catch (error) {
    next(error);
  }
};

export const getMySupportTicket = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Ticket ID");
    const ticket = await supportService.getUserTicketById(user.id, id);
    sendSuccess(res, "Support ticket retrieved", ticket);
  } catch (error) {
    next(error);
  }
};

export const replyMySupportTicket = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Ticket ID");
    const ticket = await supportService.replyToUserTicket(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Reply added to support ticket", ticket);
  } catch (error) {
    next(error);
  }
};


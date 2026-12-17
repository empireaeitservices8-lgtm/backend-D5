import type { Request, Response, NextFunction } from "express";
import { networkService } from "../services/network.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const listProfessionals = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkService.listProfessionals(user.id, req.query);
    sendSuccess(res, "Professionals retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getNetworkSummary = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkService.getSummary(user.id);
    sendSuccess(res, "Network summary retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listConnections = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkService.listConnections(user.id, req.query);
    sendSuccess(res, "Connections retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getReceivedRequests = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkService.getReceivedRequests(user.id);
    sendSuccess(res, "Received connection requests retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getSentRequests = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkService.getSentRequests(user.id);
    sendSuccess(res, "Sent connection requests retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const sendConnectionRequest = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkService.sendRequest(user.id, req.body);
    sendSuccess(res, "Connection request sent", data, 201);
  } catch (error) {
    next(error);
  }
};

export const respondToConnectionRequest = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Request ID");
    const data = await networkService.respondToRequest(user.id, id, req.body);
    sendSuccess(res, "Connection request updated", data);
  } catch (error) {
    next(error);
  }
};

export const cancelConnectionRequest = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Request ID");
    const data = await networkService.cancelRequest(user.id, id);
    sendSuccess(res, "Connection request cancelled", data);
  } catch (error) {
    next(error);
  }
};

export const removeConnection = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Connection ID");
    await networkService.removeConnection(user.id, id);
    sendSuccess(res, "Connection removed", null);
  } catch (error) {
    next(error);
  }
};


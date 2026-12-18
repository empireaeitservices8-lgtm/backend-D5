import type { Request, Response, NextFunction } from "express";
import { networkService } from "../services/network.service";
import { networkFeedGroupService } from "../services/networkFeedGroup.service";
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

export const getNetworkSuggestions = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const limit = Number(req.query.limit) || 8;
    const data = await networkService.getSuggestions(user.id, limit);
    sendSuccess(res, "Connection suggestions retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listFeed = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkFeedGroupService.listFeed(user.id, req.query);
    sendSuccess(res, "Network feed retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createFeedPost = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkFeedGroupService.createPost(
      user.id,
      req.body,
      req.file
    );
    sendSuccess(res, "Post published", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateFeedPost = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Post ID");
    const data = await networkFeedGroupService.updatePost(user.id, id, req.body);
    sendSuccess(res, "Post updated", data);
  } catch (error) {
    next(error);
  }
};

export const deleteFeedPost = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Post ID");
    await networkFeedGroupService.deletePost(user.id, id);
    sendSuccess(res, "Post deleted", null);
  } catch (error) {
    next(error);
  }
};

export const togglePostLike = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Post ID");
    const data = await networkFeedGroupService.toggleLike(user.id, id);
    sendSuccess(res, "Post reaction updated", data);
  } catch (error) {
    next(error);
  }
};

export const listPostComments = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Post ID");
    const data = await networkFeedGroupService.listComments(user.id, id);
    sendSuccess(res, "Comments retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createPostComment = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Post ID");
    const data = await networkFeedGroupService.createComment(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Comment added", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updatePostComment = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Comment ID");
    const data = await networkFeedGroupService.updateComment(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Comment updated", data);
  } catch (error) {
    next(error);
  }
};

export const deletePostComment = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Comment ID");
    await networkFeedGroupService.deleteComment(user.id, id);
    sendSuccess(res, "Comment deleted", null);
  } catch (error) {
    next(error);
  }
};

export const shareFeedPost = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Post ID");
    const data = await networkFeedGroupService.sharePost(user.id, id, req.body);
    sendSuccess(res, "Post shared to network", data, 201);
  } catch (error) {
    next(error);
  }
};

export const listGroups = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkFeedGroupService.listGroups(user.id, req.query);
    sendSuccess(res, "Specialty groups retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getGroupDetails = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Group ID");
    const data = await networkFeedGroupService.getGroupDetails(user.id, id);
    sendSuccess(res, "Group details retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const joinGroup = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Group ID");
    const data = await networkFeedGroupService.joinGroup(user.id, id);
    sendSuccess(res, "Joined group", data);
  } catch (error) {
    next(error);
  }
};

export const leaveGroup = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Group ID");
    const data = await networkFeedGroupService.leaveGroup(user.id, id);
    sendSuccess(res, "Left group", data);
  } catch (error) {
    next(error);
  }
};

export const reportNetworkContent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await networkFeedGroupService.reportContent(user.id, req.body);
    sendSuccess(res, "Content reported for moderation", data, 201);
  } catch (error) {
    next(error);
  }
};


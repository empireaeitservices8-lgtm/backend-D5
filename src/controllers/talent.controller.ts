import type { Request, Response, NextFunction } from "express";
import { talentService } from "../services/talent.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const searchEmployerTalent = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await talentService.searchTalent(user.id, req.query);
    sendSuccess(res, "Talent search completed", data);
  } catch (error) {
    next(error);
  }
};

export const getEmployerTalentProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const jobSeekerId = getParamId(req, "jobSeekerId", "Candidate ID");
    const data = await talentService.getTalentProfile(user.id, jobSeekerId);
    sendSuccess(res, "Candidate profile retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listEmployerSavedSearches = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await talentService.listSavedSearches(user.id);
    sendSuccess(res, "Saved searches retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const createEmployerSavedSearch = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await talentService.createSavedSearch(user.id, req.body);
    sendSuccess(res, "Saved search created", data, 201);
  } catch (error) {
    next(error);
  }
};

export const updateEmployerSavedSearch = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Saved search ID");
    const data = await talentService.updateSavedSearch(user.id, id, req.body);
    sendSuccess(res, "Saved search updated", data);
  } catch (error) {
    next(error);
  }
};

export const deleteEmployerSavedSearch = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Saved search ID");
    await talentService.deleteSavedSearch(user.id, id);
    sendSuccess(res, "Saved search deleted", null);
  } catch (error) {
    next(error);
  }
};

export const executeEmployerSavedSearch = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Saved search ID");
    const data = await talentService.executeSavedSearch(user.id, id, req.query);
    sendSuccess(res, "Saved search executed", data);
  } catch (error) {
    next(error);
  }
};

export const listSavedCandidates = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await talentService.listSavedCandidates(user.id);
    sendSuccess(res, "Saved candidates retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const saveCandidate = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const jobSeekerId = getParamId(req, "jobSeekerId", "Candidate ID");
    const data = await talentService.saveCandidate(
      user.id,
      jobSeekerId,
      req.body
    );
    sendSuccess(res, "Candidate saved", data, 201);
  } catch (error) {
    next(error);
  }
};

export const removeSavedCandidate = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const jobSeekerId = getParamId(req, "jobSeekerId", "Candidate ID");
    await talentService.removeSavedCandidate(user.id, jobSeekerId);
    sendSuccess(res, "Candidate removed from saved list", null);
  } catch (error) {
    next(error);
  }
};

export const sendEmployerInvitation = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await talentService.sendInvitation(user.id, req.body);
    sendSuccess(res, "Job invitation sent", data, 201);
  } catch (error) {
    next(error);
  }
};

export const listEmployerInvitations = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await talentService.listEmployerInvitations(user.id);
    sendSuccess(res, "Sent invitations retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listJobSeekerInvitations = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await talentService.listJobSeekerInvitations(
      user.id,
      req.query
    );
    sendSuccess(res, "Invitations retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const getJobSeekerInvitationDetails = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Invitation ID");
    const data = await talentService.getJobSeekerInvitationDetails(
      user.id,
      id
    );
    sendSuccess(res, "Invitation retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const respondToJobInvitation = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Invitation ID");
    const data = await talentService.respondToInvitation(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Response recorded", data);
  } catch (error) {
    next(error);
  }
};

export const markJobInvitationRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Invitation ID");
    const data = await talentService.markInvitationRead(user.id, id);
    sendSuccess(res, "Invitation marked as read", data);
  } catch (error) {
    next(error);
  }
};

export const markAllJobInvitationsRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await talentService.markAllInvitationsRead(user.id);
    sendSuccess(res, "All invitations marked as read", data);
  } catch (error) {
    next(error);
  }
};


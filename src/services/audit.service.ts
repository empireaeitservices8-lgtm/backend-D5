import { prisma } from "../config/database";
import type { Prisma } from "../generated/prisma/client";

type DbClient = Prisma.TransactionClient | typeof prisma;

export async function recordAuditLog(
  db: DbClient,
  input: {
    actorUserId: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Prisma.InputJsonValue;
  }
) {
  return db.auditLog.create({
    data: {
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    },
  });
}


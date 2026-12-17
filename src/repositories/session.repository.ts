
import { prisma } from "../config/database";

interface CreateSessionInput {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export const sessionRepository = {
  async create(data: CreateSessionInput) {
    return prisma.session.create({
      data,
    });
  },

  async findById(id: string) {
    return prisma.session.findUnique({
      where: { id },

      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
            status: true,
            isVerified: true,
          },
        },
      },
    });
  },

  async findByTokenHash(tokenHash: string) {
    return prisma.session.findUnique({
      where: { tokenHash },
    });
  },

  async revoke(id: string, userId: string) {
    return prisma.session.updateMany({
      where: {
        id,
        userId,
        revokedAt: null,
      },

      data: {
        revokedAt: new Date(),
      },
    });
  },

  async revokeAllUserSessions(userId: string) {
    return prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
      },

      data: {
        revokedAt: new Date(),
      },
    });
  },

  async deleteExpiredSessions() {
    return prisma.session.deleteMany({
      where: {
        expiresAt: {
          lte: new Date(),
        },
      },
    });
  },
};

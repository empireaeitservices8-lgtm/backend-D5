
import { prisma } from "../config/database";
import type { Prisma } from "../generated/prisma/client";

export const userRepository = {
  async findByEmail(email: string) {
    return prisma.user.findUnique({
      where: {
        email: email.toLowerCase(),
      },
    });
  },

  async findById(id: string) {
    return prisma.user.findUnique({
      where: { id },
    });
  },

  async findPublicUserById(id: string) {
    return prisma.user.findUnique({
      where: { id },

      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        isVerified: true,
        status: true,
      },
    });
  },

  async create(data: Prisma.UserCreateInput) {
    return prisma.user.create({
      data,
    });
  },

  async update(
    id: string,
    data: Prisma.UserUpdateInput
  ) {
    return prisma.user.update({
      where: { id },
      data,
    });
  },

  async updateLastLogin(id: string) {
    return prisma.user.update({
      where: { id },

      data: {
        lastLoginAt: new Date(),
      },
    });
  },

  async updatePassword(
    id: string,
    passwordHash: string
  ) {
    return prisma.user.update({
      where: { id },

      data: {
        passwordHash,
      },
    });
  },
};

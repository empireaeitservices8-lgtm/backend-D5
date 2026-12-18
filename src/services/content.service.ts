import { z } from "zod";
import { prisma } from "../config/database";
import { env } from "../config/env";
import {
  Prisma,
  type EventMode,
  type EventType,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { createNotification } from "./notification.service";
import { jobSeekerJobService } from "./jobSeekerJob.service";
import { reviewService } from "./review.service";

function activeSubscriptionFilter(
  flag: "portfolioAccessSnapshot" | "featuredProfileAccessSnapshot"
): Prisma.UserWhereInput {
  const now = new Date();
  return {
    status: "ACTIVE",
    role: "JOB_SEEKER",
    subscriptions: {
      some: {
        status: "ACTIVE",
        revokedAt: null,
        startsAt: { lte: now },
        endsAt: { gt: now },
        [flag]: true,
        ...(env.NODE_ENV === "production"
          ? {
              isTestSubscription: false,
              payments: {
                some: {
                  status: "CONFIRMED",
                  isTestPayment: false,
                  provider: { not: "TEST_GATEWAY" },
                },
              },
            }
          : {}),
      },
    },
  };
}

const publicDirectoryQuerySchema = z.object({
  search: z.string().trim().optional(),
  location: z.string().trim().optional(),
  organizationType: z.string().trim().optional(),
  specialty: z.string().trim().optional(),
  qualification: z.string().trim().optional(),
  availability: z.string().trim().optional(),
  minExperience: z.coerce.number().int().min(0).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  verifiedOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  hiringOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  sort: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const eventQuerySchema = z.object({
  search: z.string().trim().optional(),
  category: z
    .enum([
      "CONFERENCE",
      "WORKSHOP",
      "WEBINAR",
      "COURSE",
      "JOB_FAIR",
      "HEALTH_FAIR",
      "SHORT_COURSE",
    ])
    .optional(),
  mode: z.enum(["ONLINE", "OFFLINE", "HYBRID"]).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  freeOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  certificateOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const courseQuerySchema = z.object({
  search: z.string().trim().optional(),
  category: z.string().trim().optional(),
  mode: z.enum(["ONLINE", "OFFLINE", "HYBRID"]).optional(),
  freeOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const newsQuerySchema = z.object({
  search: z.string().trim().optional(),
  category: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const registerEventSchema = z.object({
  eventId: z.string().uuid("Valid event ID is required"),
});

const enrollCourseSchema = z.object({
  courseId: z.string().uuid("Valid course ID is required"),
});

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "D5"
  );
}

const brandPalette = [
  "bg-blue-50 text-blue-700",
  "bg-emerald-50 text-emerald-700",
  "bg-violet-50 text-violet-700",
  "bg-orange-50 text-orange-700",
  "bg-cyan-50 text-cyan-700",
];

function formatEvent(
  e: Prisma.EventGetPayload<{
    include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } };
  }>
) {
  const effectiveDeadline = e.registrationDeadline ?? e.startDate;
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    organizer: e.organizer,
    category: e.category,
    mode: e.mode,
    status: e.status,
    startDate: e.startDate.toISOString(),
    endDate: e.endDate?.toISOString() ?? undefined,
    registrationDeadline: e.registrationDeadline?.toISOString() ?? undefined,
    location: e.location,
    meetingLink: undefined, // Never expose private meeting links publicly
    duration: e.duration,
    price: Number(e.price),
    isFree: Number(e.price) === 0,
    currency: e.currency,
    capacity: e.capacity ?? undefined,
    registeredCount: e._count.registrations,
    certificateProvided: e.certificateProvided,
    registrationOpen:
      e.status === "PUBLISHED" &&
      effectiveDeadline.getTime() > Date.now() &&
      (e.capacity === null || e._count.registrations < e.capacity),
    image: e.bannerImage ?? undefined,
    isFeatured: e.isFeatured,
  };
}

function publishedNewsWhere(
  now = new Date(),
  extra: Prisma.NewsArticleWhereInput = {}
): Prisma.NewsArticleWhereInput {
  return {
    status: "PUBLISHED",
    AND: [
      { OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] },
      extra,
    ],
  };
}

export const contentService = {
  // Public Home aggregation
  async getPublicHomeData() {
    const now = new Date();
    const [
      jobsResult,
      employers,
      professionals,
      events,
      courses,
      news,
      specialties,
      sections,
    ] = await Promise.all([
      jobSeekerJobService.getJobs({ page: 1, limit: 6, sort: "LATEST" }),
      prisma.employerProfile.findMany({
        where: { user: { status: "ACTIVE", role: "EMPLOYER" } },
        orderBy: [{ verificationStatus: "desc" }, { createdAt: "desc" }],
        take: 6,
        include: {
          _count: {
            select: {
              jobs: { where: { status: "PUBLISHED", vacancies: { gt: 0 } } },
            },
          },
        },
      }),
      prisma.jobSeekerProfile.findMany({
        where: {
          visibleToEmployers: true,
          user: activeSubscriptionFilter("featuredProfileAccessSnapshot"),
        },
        orderBy: [{ verificationStatus: "desc" }, { experienceYears: "desc" }],
        take: 4,
        include: {
          user: { select: { fullName: true } },
          education: true,
          skills: true,
        },
      }),
      prisma.event.findMany({
        where: { status: "PUBLISHED", startDate: { gte: now } },
        orderBy: [{ isFeatured: "desc" }, { startDate: "asc" }],
        take: 4,
        include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } },
      }),
      prisma.course.findMany({
        where: { status: "PUBLISHED" },
        orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
        take: 4,
      }),
      prisma.newsArticle.findMany({
        where: publishedNewsWhere(now),
        orderBy: [{ isPinned: "desc" }, { isFeatured: "desc" }, { publishedAt: "desc" }],
        take: 3,
      }),
      prisma.masterCategory.findMany({
        where: { kind: "SPECIALTY", isActive: true },
        orderBy: { sortOrder: "asc" },
      }),
      prisma.contentSection.findMany({
        where: { isActive: true },
      }),
    ]);

    return {
      featuredJobs: jobsResult.jobs,
      trustedEmployers: employers.map((emp, idx) => ({
        id: emp.id,
        name: emp.organizationName,
        initials: getInitials(emp.organizationName),
        logo: emp.logo ?? undefined,
        location: [emp.city, emp.state].filter(Boolean).join(", ") || emp.country,
        organizationType: emp.organizationType,
        openJobs: emp._count.jobs,
        isVerified: emp.verificationStatus === "VERIFIED",
        brandColor: brandPalette[idx % brandPalette.length],
      })),
      featuredProfessionals: professionals.map((p, idx) => ({
        id: p.id,
        fullName: p.user.fullName,
        initials: getInitials(p.user.fullName),
        designation: p.designation ?? "Healthcare Professional",
        specialty: p.specialty ?? "Healthcare",
        qualification: p.education.map((e) => e.degree).join(", ") || "",
        experienceYears: p.experienceYears,
        location: [p.city, p.state].filter(Boolean).join(", ") || p.country,
        rating: 0,
        reviewCount: 0,
        isVerified: p.verificationStatus === "VERIFIED",
        availability: p.openToWork ? "OPEN_TO_WORK" : "NOT_AVAILABLE",
        skills: p.skills.map((s) => s.name),
        profileImage: p.profileImage ?? undefined,
        avatarColor: brandPalette[idx % brandPalette.length],
      })),
      upcomingEvents: events.map(formatEvent),
      featuredCourses: courses.map((c) => ({
        id: c.id,
        title: c.title,
        category: c.category,
        instructorName: c.instructorName,
        description: c.description,
        duration: c.duration,
        mode: c.mode,
        price: Number(c.price),
        currency: c.currency,
        bannerImage: c.bannerImage ?? undefined,
        certificateProvided: c.certificateProvided,
        isFeatured: c.isFeatured,
      })),
      latestNews: news.map((n) => ({
        id: n.id,
        slug: n.slug,
        title: n.title,
        excerpt: n.excerpt,
        category: n.category,
        author: n.author,
        authorDesignation: n.authorDesignation ?? undefined,
        coverImage: n.coverImage ?? undefined,
        readingTime: n.readingTime,
        publishedAt: (n.publishedAt ?? n.createdAt).toISOString(),
        isFeatured: n.isFeatured,
        isPinned: n.isPinned,
        viewCount: n.viewCount,
      })),
      specialties,
      contentSections: sections,
    };
  },

  // Public Employers Directory
  async listPublicEmployers(query: unknown) {
    const {
      search,
      location,
      organizationType,
      verifiedOnly,
      hiringOnly,
      page,
      limit,
    } = publicDirectoryQuerySchema.parse(query);

    const conditions: Prisma.EmployerProfileWhereInput[] = [
      { user: { status: "ACTIVE", role: "EMPLOYER" } },
    ];
    if (verifiedOnly) conditions.push({ verificationStatus: "VERIFIED" });
    if (organizationType) {
      conditions.push({ organizationType: { contains: organizationType } });
    }
    if (hiringOnly) {
      conditions.push({
        jobs: { some: { status: "PUBLISHED", vacancies: { gt: 0 } } },
      });
    }
    if (location) {
      conditions.push({
        OR: [
          { city: { contains: location } },
          { state: { contains: location } },
          { country: { contains: location } },
        ],
      });
    }
    if (search) {
      conditions.push({
        OR: [
          { organizationName: { contains: search } },
          { organizationType: { contains: search } },
          { description: { contains: search } },
        ],
      });
    }

    const where: Prisma.EmployerProfileWhereInput = { AND: conditions };

    const [rows, total] = await Promise.all([
      prisma.employerProfile.findMany({
        where,
        orderBy: [{ verificationStatus: "desc" }, { organizationName: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          _count: {
            select: {
              jobs: { where: { status: "PUBLISHED", vacancies: { gt: 0 } } },
            },
          },
        },
      }),
      prisma.employerProfile.count({ where }),
    ]);

    return {
      items: rows.map((emp, idx) => ({
        id: emp.id,
        name: emp.organizationName,
        initials: getInitials(emp.organizationName),
        logo: emp.logo ?? undefined,
        location: [emp.city, emp.state].filter(Boolean).join(", ") || emp.country,
        organizationType: emp.organizationType,
        openJobs: emp._count.jobs,
        isVerified: emp.verificationStatus === "VERIFIED",
        brandColor: brandPalette[idx % brandPalette.length],
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getPublicEmployerById(employerId: string) {
    const now = new Date();
    const emp = await prisma.employerProfile.findFirst({
      where: {
        id: employerId,
        user: { status: "ACTIVE", role: "EMPLOYER" },
      },
      include: {
        jobs: {
          where: {
            status: "PUBLISHED",
            vacancies: { gt: 0 },
            OR: [
              { applicationDeadline: null },
              { applicationDeadline: { gt: now } },
            ],
          },
          orderBy: { publishedAt: "desc" },
          include: { skills: true },
        },
      },
    });

    if (!emp) throw new AppError("Employer not found", 404);

    return {
      id: emp.id,
      name: emp.organizationName,
      initials: getInitials(emp.organizationName),
      logo: emp.logo ?? undefined,
      coverImage: emp.coverImage ?? undefined,
      location:
        [emp.city, emp.state, emp.country].filter(Boolean).join(", ") ||
        emp.country,
      organizationType: emp.organizationType,
      openJobs: emp.jobs.length,
      isVerified: emp.verificationStatus === "VERIFIED",
      brandColor: brandPalette[0],
      details: {
        description: emp.description ?? "",
        address: emp.address ?? [emp.city, emp.state, emp.country].filter(Boolean).join(", "),
        website: emp.website ?? undefined,
        email: emp.contactEmail ?? undefined,
        phone: emp.contactPhone ?? undefined,
        establishedYear: emp.establishedYear ?? undefined,
        employeeCount: emp.employeeCount ?? undefined,
      },
      jobs: emp.jobs.map((j) => ({
        id: j.id,
        title: j.title,
        employerName: emp.organizationName,
        isVerified: emp.verificationStatus === "VERIFIED",
        location: [j.city, j.state, j.country].filter(Boolean).join(", "),
        specialty: j.specialty,
        jobType: j.jobType,
        workMode: j.workMode,
        experience:
          j.experienceMax !== null
            ? `${j.experienceMin}-${j.experienceMax} years`
            : `${j.experienceMin}+ years`,
        salaryMin: j.showSalary && j.salaryMin !== null ? Number(j.salaryMin) : 0,
        salaryMax: j.showSalary && j.salaryMax !== null ? Number(j.salaryMax) : 0,
        currency: j.currency,
        postedAt: (j.publishedAt ?? j.createdAt).toISOString(),
        isFeatured: j.isFeatured,
      })),
    };
  },

  // Public Professionals Directory
  async listPublicProfessionals(query: unknown) {
    const {
      search,
      location,
      specialty,
      qualification,
      availability,
      minExperience,
      minRating,
      verifiedOnly,
      sort,
      page,
      limit,
    } = publicDirectoryQuerySchema.parse(query);

    const conditions: Prisma.JobSeekerProfileWhereInput[] = [
      { visibleToEmployers: true },
      { verificationStatus: "VERIFIED" },
      { user: activeSubscriptionFilter("portfolioAccessSnapshot") },
    ];
    if (verifiedOnly) conditions.push({ verificationStatus: "VERIFIED" });
    if (specialty) conditions.push({ specialty: { contains: specialty } });
    if (availability === "OPEN_TO_WORK" || availability === "AVAILABLE_IMMEDIATELY") {
      conditions.push({ openToWork: true });
    } else if (availability === "NOT_AVAILABLE") {
      conditions.push({ openToWork: false });
    }
    if (minExperience !== undefined) {
      conditions.push({ experienceYears: { gte: minExperience } });
    }
    if (qualification) {
      conditions.push({
        education: { some: { degree: { contains: qualification } } },
      });
    }
    if (location) {
      conditions.push({
        OR: [
          { city: { contains: location } },
          { state: { contains: location } },
          { country: { contains: location } },
        ],
      });
    }
    if (search) {
      conditions.push({
        OR: [
          { user: { fullName: { contains: search } } },
          { designation: { contains: search } },
          { specialty: { contains: search } },
          { education: { some: { degree: { contains: search } } } },
          { skills: { some: { name: { contains: search } } } },
        ],
      });
    }

    const now = new Date();
    const where: Prisma.JobSeekerProfileWhereInput = { AND: conditions };

    const matchingRows = await prisma.jobSeekerProfile.findMany({
      where,
      orderBy: [{ verificationStatus: "desc" }, { experienceYears: "desc" }],
      include: {
        user: {
          select: {
            fullName: true,
            subscriptions: {
              where: {
                status: "ACTIVE",
                revokedAt: null,
                startsAt: { lte: now },
                endsAt: { gt: now },
                featuredProfileAccessSnapshot: true,
                ...(env.NODE_ENV === "production" ? { isTestSubscription: false } : {}),
              },
              take: 1,
              select: { id: true },
            },
          },
        },
        education: true,
        skills: true,
      },
    });

    const ratingMap = await reviewService.getAggregatesForProfiles(
      matchingRows.map((p) => p.id)
    );

    const mapped = matchingRows.map((p, idx) => {
      const agg = ratingMap.get(p.id);
      return {
        id: p.id,
        fullName: p.user.fullName,
        initials: getInitials(p.user.fullName),
        designation: p.designation ?? "Healthcare Professional",
        specialty: p.specialty ?? "Healthcare",
        qualification: p.education.map((e) => e.degree).join(", ") || "",
        experienceYears: p.experienceYears,
        location: [p.city, p.state].filter(Boolean).join(", ") || p.country,
        rating: agg?.averageRating ?? 0,
        reviewCount: agg?.reviewCount ?? 0,
        isVerified: p.verificationStatus === "VERIFIED",
        isFeatured: p.user.subscriptions.length > 0,
        availability: p.openToWork ? "OPEN_TO_WORK" : "NOT_AVAILABLE",
        skills: p.skills.map((s) => s.name),
        profileImage: p.profileImage ?? undefined,
        avatarColor: brandPalette[idx % brandPalette.length],
      };
    });

    const ratingFiltered =
      minRating !== undefined && minRating > 0
        ? mapped.filter((item) => item.reviewCount > 0 && item.rating >= minRating)
        : mapped;

    ratingFiltered.sort((a, b) => {
      switch (sort) {
        case "MOST_EXPERIENCED":
          return b.experienceYears - a.experienceYears;
        case "NAME_ASC":
          return a.fullName.localeCompare(b.fullName);
        case "NAME_DESC":
          return b.fullName.localeCompare(a.fullName);
        case "VERIFIED_FIRST":
          return (
            Number(b.isVerified) - Number(a.isVerified) ||
            b.rating - a.rating ||
            b.reviewCount - a.reviewCount
          );
        case "HIGHEST_RATED":
        default: {
          // Genuine rating ranking only (never boost paid featured placement above higher ratings)
          const scoreA = a.reviewCount > 0 ? a.rating : -1;
          const scoreB = b.reviewCount > 0 ? b.rating : -1;
          return (
            scoreB - scoreA ||
            b.reviewCount - a.reviewCount ||
            b.experienceYears - a.experienceYears
          );
        }
      }
    });

    const total = ratingFiltered.length;
    const totalPages = Math.ceil(total / limit);
    const items = ratingFiltered.slice((page - 1) * limit, page * limit);

    return {
      items,
      total,
      page,
      limit,
      totalPages,
      stats: {
        totalProfessionals: mapped.length,
        verifiedProfessionals: mapped.filter((m) => m.isVerified).length,
        availableProfessionals: mapped.filter(
          (m) => m.availability === "OPEN_TO_WORK"
        ).length,
      },
    };
  },

  async getPublicProfessionalById(profileId: string) {
    const now = new Date();
    const p = await prisma.jobSeekerProfile.findFirst({
      where: {
        id: profileId,
        visibleToEmployers: true,
        verificationStatus: "VERIFIED",
        user: activeSubscriptionFilter("portfolioAccessSnapshot"),
      },
      include: {
        user: {
          select: {
            fullName: true,
            subscriptions: {
              where: {
                status: "ACTIVE",
                revokedAt: null,
                startsAt: { lte: now },
                endsAt: { gt: now },
                featuredProfileAccessSnapshot: true,
                ...(env.NODE_ENV === "production" ? { isTestSubscription: false } : {}),
              },
              take: 1,
              select: { id: true },
            },
          },
        },
        education: { orderBy: { graduationYear: "desc" } },
        workExperience: { orderBy: { startDate: "desc" } },
        certifications: true,
        registrations: true,
        languages: true,
        skills: true,
        portfolioItems: {
          where: { isPublished: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        },
      },
    });
    if (!p) throw new AppError("Professional profile not found", 404);

    const [reviewData, connectionCount] = await Promise.all([
      reviewService.getPublicProfileReviews(p.id),
      prisma.professionalConnection.count({
        where: {
          status: "ACCEPTED",
          OR: [{ requesterId: p.id }, { recipientId: p.id }],
        },
      }),
    ]);

    return {
      id: p.id,
      fullName: p.user.fullName,
      initials: getInitials(p.user.fullName),
      designation: p.designation ?? "Healthcare Professional",
      specialty: p.specialty ?? "Healthcare",
      qualification: p.education.map((e) => e.degree).join(", ") || "",
      experienceYears: p.experienceYears,
      location: [p.city, p.state, p.country].filter(Boolean).join(", "),
      rating: reviewData.averageRating,
      reviewCount: reviewData.reviewCount,
      ratingDistribution: reviewData.distribution,
      connectionCount,
      isVerified: p.verificationStatus === "VERIFIED",
      isFeatured: p.user.subscriptions.length > 0,
      availability: p.openToWork ? "OPEN_TO_WORK" : "NOT_AVAILABLE",
      skills: p.skills.map((s) => s.name),
      profileImage: p.profileImage ?? undefined,
      avatarColor: brandPalette[0],
      // Never expose private email, phone, resumes, or credential document files publicly
      details: {
        summary: p.professionalSummary ?? "",
        education: p.education,
        experience: p.workExperience.map((w) => ({
          id: w.id,
          designation: w.designation,
          organization: w.organization,
          startDate: w.startDate.toISOString().slice(0, 10),
          endDate: w.endDate ? w.endDate.toISOString().slice(0, 10) : undefined,
          isCurrent: w.currentlyWorking,
          description: w.responsibilities ?? "",
        })),
        certifications: p.certifications.map((c) => ({
          id: c.id,
          name: c.name,
          issuingOrganization: c.issuingOrganization,
          issuedYear: c.issueDate ? c.issueDate.getFullYear() : undefined,
          expiryYear: c.expiryDate ? c.expiryDate.getFullYear() : undefined,
        })),
        registrations: p.registrations.map((r) => ({
          id: r.id,
          councilName: r.councilName,
          registrationNumber: r.registrationNumber,
          registrationDate: r.registrationDate.toISOString().slice(0, 10),
          expiryDate: r.expiryDate ? r.expiryDate.toISOString().slice(0, 10) : undefined,
        })),
        languages: p.languages.map((l) => l.language),
        specializations: p.specialty ? [p.specialty] : [],
        preferredLocations: p.preferredLocation ? [p.preferredLocation] : [],
        preferredJobTypes: p.preferredJobType ? [p.preferredJobType] : [],
        portfolio: p.portfolioItems.map((item) => ({
          id: item.id,
          title: item.title,
          category: item.category ?? undefined,
          description: item.description,
          url: item.url ?? undefined,
        })),
        reviews: reviewData.reviews,
      },
    };
  },

  // Public & Job Seeker Events
  async listPublishedEvents(query: unknown) {
    const {
      search,
      category,
      mode,
      dateFrom,
      dateTo,
      freeOnly,
      certificateOnly,
      page,
      limit,
    } = eventQuerySchema.parse(query);

    const parsedFrom =
      dateFrom && !Number.isNaN(Date.parse(dateFrom))
        ? new Date(dateFrom)
        : undefined;
    const parsedTo =
      dateTo && !Number.isNaN(Date.parse(dateTo)) ? new Date(dateTo) : undefined;

    const where: Prisma.EventWhereInput = {
      status: "PUBLISHED",
      ...(category ? { category: category as EventType } : {}),
      ...(mode ? { mode: mode as EventMode } : {}),
      ...(freeOnly ? { price: { equals: 0 } } : {}),
      ...(certificateOnly ? { certificateProvided: true } : {}),
      ...(parsedFrom || parsedTo
        ? {
            startDate: {
              ...(parsedFrom ? { gte: parsedFrom } : {}),
              ...(parsedTo ? { lte: parsedTo } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search } },
              { description: { contains: search } },
              { organizer: { contains: search } },
              { location: { contains: search } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.event.findMany({
        where,
        orderBy: [{ isFeatured: "desc" }, { startDate: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } },
      }),
      prisma.event.count({ where }),
    ]);

    return {
      items: rows.map(formatEvent),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getPublishedEventById(eventId: string) {
    const event = await prisma.event.findFirst({
      where: { id: eventId, status: "PUBLISHED" },
      include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } },
    });
    if (!event) throw new AppError("Event not found", 404);
    return formatEvent(event);
  },

  async getEventRegistrationSummary(userId: string) {
    const now = new Date();
    const [total, upcoming, attended, certificates] =
      await Promise.all([
        prisma.eventRegistration.count({
          where: { userId, status: { not: "CANCELLED" } },
        }),
        prisma.eventRegistration.count({
          where: {
            userId,
            status: "REGISTERED",
            event: { startDate: { gte: now } },
          },
        }),
        prisma.eventRegistration.count({
          where: { userId, status: "ATTENDED" },
        }),
        prisma.eventRegistration.count({
          where: { userId, certificateIssuedAt: { not: null } },
        }),
      ]);

    return { total, upcoming, attended, certificates };
  },

  async registerForEvent(userId: string, body: unknown) {
    const { eventId } = registerEventSchema.parse(body);

    return prisma.$transaction(async (tx) => {
      // Acquire row lock on the event so concurrent registrations cannot exceed capacity
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          title: string;
          status: string;
          startDate: Date;
          registrationDeadline: Date | null;
          capacity: number | null;
          price: Prisma.Decimal | number | string;
        }>
      >`SELECT id, title, status, start_date AS startDate, registration_deadline AS registrationDeadline, capacity, price FROM events WHERE id = ${eventId} FOR UPDATE`;

      const event = locked[0];
      if (!event || event.status !== "PUBLISHED") {
        throw new AppError("Event not found or unavailable", 404);
      }
      if (Number(event.price) > 0) {
        throw new AppError(
          "Paid event registration checkout is deferred until live payment gateway integration is approved.",
          400
        );
      }
      const effectiveDeadline = event.registrationDeadline ?? event.startDate;
      if (new Date(effectiveDeadline).getTime() <= Date.now()) {
        throw new AppError("Registration deadline for this event has passed", 400);
      }

      const existing = await tx.eventRegistration.findUnique({
        where: { eventId_userId: { eventId, userId } },
      });
      if (existing && existing.status !== "CANCELLED") {
        throw new AppError("You are already registered for this event", 409);
      }

      const activeRegistrationsCount = await tx.eventRegistration.count({
        where: { eventId, status: { not: "CANCELLED" } },
      });
      if (
        event.capacity !== null &&
        activeRegistrationsCount >= event.capacity
      ) {
        throw new AppError("This event has reached maximum capacity", 400);
      }

      const reg = existing
        ? await tx.eventRegistration.update({
            where: { id: existing.id },
            data: { status: "REGISTERED" },
          })
        : await tx.eventRegistration.create({
            data: { eventId, userId, status: "REGISTERED" },
          });

      await createNotification(tx, {
        userId,
        type: "EVENT_REGISTRATION",
        title: "Event Registration Confirmed",
        message: `You are registered for "${event.title}".`,
        link: "/job-seeker/events",
        entityType: "EventRegistration",
        entityId: reg.id,
      });

      return reg;
    });
  },

  async listMyEventRegistrations(userId: string, query: { status?: string; page?: number; limit?: number }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);
    const where: Prisma.EventRegistrationWhereInput = {
      userId,
      ...(query.status
        ? { status: query.status as "REGISTERED" | "ATTENDED" | "CANCELLED" }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.eventRegistration.findMany({
        where,
        orderBy: { registeredAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          event: { include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } } },
        },
      }),
      prisma.eventRegistration.count({ where }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        eventId: r.eventId,
        status: r.status,
        registeredAt: r.registeredAt.toISOString(),
        certificateCode: r.certificateCode ?? undefined,
        certificateIssuedAt: r.certificateIssuedAt?.toISOString(),
        event: formatEvent(r.event),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async cancelEventRegistration(userId: string, registrationId: string) {
    const existing = await prisma.eventRegistration.findFirst({
      where: { id: registrationId, userId },
    });
    if (!existing) throw new AppError("Registration not found", 404);
    if (existing.status === "ATTENDED") {
      throw new AppError("Attended event registration cannot be cancelled", 400);
    }

    return prisma.eventRegistration.update({
      where: { id: existing.id },
      data: { status: "CANCELLED" },
    });
  },

  async listEventCertificates(userId: string) {
    const rows = await prisma.eventRegistration.findMany({
      where: { userId, certificateIssuedAt: { not: null } },
      include: { event: { select: { id: true, title: true } } },
      orderBy: { certificateIssuedAt: "desc" },
    });

    return rows.map((r) => ({
      id: r.id,
      eventId: r.eventId,
      registrationId: r.id,
      eventTitle: r.event.title,
      certificateCode: r.certificateCode,
      issuedAt: r.certificateIssuedAt!.toISOString(),
    }));
  },

  // Courses
  async listPublishedCourses(query: unknown) {
    const { search, category, mode, freeOnly, page, limit } =
      courseQuerySchema.parse(query);
    const where: Prisma.CourseWhereInput = {
      status: "PUBLISHED",
      ...(category ? { category: { contains: category } } : {}),
      ...(mode ? { mode: mode as EventMode } : {}),
      ...(freeOnly ? { price: { equals: 0 } } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search } },
              { description: { contains: search } },
              { instructorName: { contains: search } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.course.findMany({
        where,
        orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: { _count: { select: { enrollments: true } } },
      }),
      prisma.course.count({ where }),
    ]);

    return {
      items: rows.map((c) => ({
        ...c,
        price: Number(c.price),
        enrolledCount: c._count.enrollments,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getPublishedCourseById(courseId: string) {
    const c = await prisma.course.findFirst({
      where: { id: courseId, status: "PUBLISHED" },
      include: { _count: { select: { enrollments: true } } },
    });
    if (!c) throw new AppError("Course not found", 404);
    return {
      ...c,
      price: Number(c.price),
      enrolledCount: c._count.enrollments,
    };
  },

  async enrollInCourse(userId: string, body: unknown) {
    const { courseId } = enrollCourseSchema.parse(body);

    return prisma.$transaction(async (tx) => {
      const course = await tx.course.findFirst({
        where: { id: courseId, status: "PUBLISHED" },
      });
      if (!course) throw new AppError("Course not found or unavailable", 404);
      if (Number(course.price) > 0) {
        throw new AppError(
          "Paid course checkout is deferred until live payment gateway integration is approved.",
          400
        );
      }

      const existing = await tx.courseEnrollment.findUnique({
        where: { courseId_userId: { courseId, userId } },
      });
      if (existing && existing.status !== "CANCELLED") {
        throw new AppError("You are already enrolled in this course", 409);
      }

      const enrollment = existing
        ? await tx.courseEnrollment.update({
            where: { id: existing.id },
            data: { status: "ENROLLED" },
          })
        : await tx.courseEnrollment.create({
            data: { courseId, userId, status: "ENROLLED" },
          });

      await createNotification(tx, {
        userId,
        type: "COURSE_ENROLLMENT",
        title: "Course Enrollment Confirmed",
        message: `You have enrolled in "${course.title}".`,
        link: "/job-seeker/events",
        entityType: "CourseEnrollment",
        entityId: enrollment.id,
      });

      return enrollment;
    });
  },

  async listMyCourseEnrollments(userId: string) {
    const rows = await prisma.courseEnrollment.findMany({
      where: { userId },
      orderBy: { enrolledAt: "desc" },
      include: { course: true },
    });
    return rows.map((r) => ({
      ...r,
      course: { ...r.course, price: Number(r.course.price) },
    }));
  },

  // Public News
  async listPublishedNews(query: unknown, viewerUserId?: string) {
    const { search, category, page, limit } = newsQuerySchema.parse(query);
    const now = new Date();
    const where = publishedNewsWhere(now, {
      ...(category && category !== "ALL" ? { category } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search } },
              { excerpt: { contains: search } },
              { content: { contains: search } },
              { author: { contains: search } },
            ],
          }
        : {}),
    });

    const [rows, total] = await Promise.all([
      prisma.newsArticle.findMany({
        where,
        orderBy: [
          { isPinned: "desc" },
          { isFeatured: "desc" },
          { publishedAt: "desc" },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.newsArticle.count({ where }),
    ]);

    const bookmarkedIds =
      viewerUserId && rows.length > 0
        ? new Set(
            (
              await prisma.newsBookmark.findMany({
                where: {
                  userId: viewerUserId,
                  articleId: { in: rows.map((r) => r.id) },
                },
                select: { articleId: true },
              })
            ).map((b) => b.articleId)
          )
        : new Set<string>();

    return {
      items: rows.map((n) => ({
        id: n.id,
        slug: n.slug,
        title: n.title,
        excerpt: n.excerpt,
        category: n.category,
        author: n.author,
        authorDesignation: n.authorDesignation ?? undefined,
        coverImage: n.coverImage ?? undefined,
        readingTime: n.readingTime,
        publishedAt: (n.publishedAt ?? n.createdAt).toISOString(),
        isFeatured: n.isFeatured,
        isPinned: n.isPinned,
        viewCount: n.viewCount,
        isBookmarked: bookmarkedIds.has(n.id),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getPublishedNewsBySlug(
    slug: string,
    viewerKey?: string,
    viewerUserId?: string
  ) {
    const now = new Date();
    const article = await prisma.newsArticle.findFirst({
      where: publishedNewsWhere(now, { slug }),
    });
    if (!article) throw new AppError("Article not found", 404);

    let viewCount = article.viewCount;
    if (viewerKey) {
      try {
        const [, updatedArticle] = await prisma.$transaction([
          prisma.newsArticleView.create({
            data: { articleId: article.id, viewerKey },
          }),
          prisma.newsArticle.update({
            where: { id: article.id },
            data: { viewCount: { increment: 1 } },
            select: { viewCount: true },
          }),
        ]);
        viewCount = updatedArticle.viewCount;
      } catch (err) {
        if (
          !(
            err instanceof Prisma.PrismaClientKnownRequestError &&
            err.code === "P2002"
          )
        ) {
          throw err;
        }
      }
    }

    const bookmark = viewerUserId
      ? await prisma.newsBookmark.findUnique({
          where: {
            articleId_userId: { articleId: article.id, userId: viewerUserId },
          },
          select: { id: true },
        })
      : null;

    return {
      ...article,
      viewCount,
      authorDesignation: article.authorDesignation ?? undefined,
      isBookmarked: Boolean(bookmark),
      publishedAt: (article.publishedAt ?? article.createdAt).toISOString(),
    };
  },

  async listPublicMasterCategories(kind?: string) {
    return prisma.masterCategory.findMany({
      where: { isActive: true, ...(kind ? { kind } : {}) },
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    });
  },

  async listPublicContentSections() {
    return prisma.contentSection.findMany({
      where: { isActive: true },
    });
  },
};


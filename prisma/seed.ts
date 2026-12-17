
import "dotenv/config";

import { prisma } from "../src/config/database";
import { hashPassword } from "../src/utils/password";

async function main() {
  console.log("Starting D5 Connect database seed...");

  const fullName =
    process.env.ADMIN_NAME?.trim() ||
    "D5 Connect Admin";

  const email =
    process.env.ADMIN_EMAIL?.trim().toLowerCase();

  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error(
      "ADMIN_EMAIL and ADMIN_PASSWORD are required."
    );
  }

  if (
    password.length < 12 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    throw new Error(
      "Admin password must contain at least 12 characters and not exceed 72 bytes."
    );
  }

  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    if (existingUser.role !== "ADMIN") {
      throw new Error(
        "This email is already associated with a non-admin account."
      );
    }

    console.log("Admin account already exists.");
    await seedMasterData();
    return;
  }

  const passwordHash = await hashPassword(password);

  const admin = await prisma.user.create({
    data: {
      fullName,
      email,
      passwordHash,

      role: "ADMIN",
      status: "ACTIVE",

      isVerified: true,
      emailVerified: false,

      adminProfile: {
        create: {
          designation: "Super Administrator",
        },
      },
    },

    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      status: true,
    },
  });

  console.log("Admin created successfully.");
  console.table(admin);

  await seedMasterData();

  console.log("Database seed completed.");
}

async function seedMasterData() {
  const specialties = [
    "Doctors",
    "Nursing",
    "Allied Health",
    "Pharmacy",
    "Laboratory",
    "Administration",
    "Cardiology",
    "Critical Care",
    "Orthopedics",
    "Physiotherapy",
  ];

  await prisma.masterCategory.createMany({
    skipDuplicates: true,
    data: specialties.map((name, index) => ({
      kind: "SPECIALTY",
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      isActive: true,
      sortOrder: index + 1,
    })),
  });

  const plans = [
    {
      code: "job-seeker-basic",
      name: "Basic",
      audience: "JOB_SEEKER" as const,
      description: "Everything you need to start your healthcare career journey.",
      monthlyPrice: 0,
      yearlyPrice: 0,
      jobPostLimit: null,
      talentSearchLimit: null,
      featuredJobAccess: false,
      isPopular: false,
      features: [
        "Create a professional profile",
        "Browse healthcare job openings",
        "Apply for available jobs",
        "Save favourite jobs",
        "Track job applications",
      ],
    },
    {
      code: "job-seeker-premium",
      name: "Premium",
      audience: "JOB_SEEKER" as const,
      description: "Increase your visibility and discover more career opportunities.",
      monthlyPrice: 299,
      yearlyPrice: 2870,
      jobPostLimit: null,
      talentSearchLimit: null,
      featuredJobAccess: false,
      isPopular: true,
      features: [
        "Everything in Basic",
        "Enhanced profile visibility",
        "Advanced job alerts",
        "Resume management",
        "Expanded professional networking",
        "Priority customer support",
      ],
    },
    {
      code: "job-seeker-career-plus",
      name: "Career Plus",
      audience: "JOB_SEEKER" as const,
      description: "Additional tools for ambitious healthcare professionals.",
      monthlyPrice: 599,
      yearlyPrice: 5750,
      jobPostLimit: null,
      talentSearchLimit: null,
      featuredJobAccess: false,
      isPopular: false,
      features: [
        "Everything in Premium",
        "Featured professional profile",
        "Advanced profile insights",
        "Personalised job recommendations",
        "Priority support",
      ],
    },
    {
      code: "employer-starter",
      name: "Starter",
      audience: "EMPLOYER" as const,
      description: "Get started with healthcare recruitment at no cost.",
      monthlyPrice: 0,
      yearlyPrice: 0,
      jobPostLimit: 3,
      talentSearchLimit: 10,
      featuredJobAccess: false,
      isPopular: false,
      features: [
        "Create an employer profile",
        "Up to 3 active job postings",
        "Receive job applications",
        "Basic candidate management",
      ],
    },
    {
      code: "employer-professional",
      name: "Professional",
      audience: "EMPLOYER" as const,
      description: "Powerful recruitment tools for growing healthcare organisations.",
      monthlyPrice: 1999,
      yearlyPrice: 19190,
      jobPostLimit: 10,
      talentSearchLimit: 100,
      featuredJobAccess: false,
      isPopular: true,
      features: [
        "Everything in Starter",
        "10 active job postings",
        "Advanced candidate search",
        "Candidate shortlisting & interviews",
        "Send job invitations",
        "Recruitment analytics",
      ],
    },
    {
      code: "employer-enterprise",
      name: "Enterprise",
      audience: "EMPLOYER" as const,
      description: "Comprehensive recruitment solutions for large organisations.",
      monthlyPrice: 4999,
      yearlyPrice: 47990,
      jobPostLimit: null,
      talentSearchLimit: null,
      featuredJobAccess: true,
      isPopular: false,
      features: [
        "Everything in Professional",
        "Unlimited active job postings",
        "Featured job listings",
        "Advanced recruitment analytics",
        "Dedicated recruitment support",
      ],
    },
  ];

  await prisma.membershipPlan.createMany({
    skipDuplicates: true,
    data: plans,
  });

  console.log("Master categories and membership plans seeded.");
}

main()
  .catch((error) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

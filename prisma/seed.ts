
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
    await seedSampleEmployers();
    await seedSampleJobSeekers();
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
  await seedSampleEmployers();
  await seedSampleJobSeekers();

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
      description: "Essential tools to start applying for verified healthcare jobs.",
      price: 299,
      durationMonths: 1,
      monthlyPrice: 299,
      yearlyPrice: 299,
      applicationLimit: 10,
      isUnlimitedApplications: false,
      jobPostLimit: 0,
      isUnlimitedJobPosts: false,
      talentSearchAccess: false,
      talentSearchLimit: null,
      viewApplicantsAccess: false,
      chatAccess: true,
      newsPostAccess: true,
      portfolioAccess: false,
      featuredProfileAccess: false,
      featuredJobAccess: false,
      isPopular: false,
      features: [
        "Create a professional profile",
        "Browse healthcare job openings",
        "Save favourite jobs",
        "Track job applications",
      ],
    },
    {
      code: "job-seeker-standard",
      name: "Standard",
      audience: "JOB_SEEKER" as const,
      description: "Expanded job applications and public portfolio visibility for healthcare professionals.",
      price: 799,
      durationMonths: 3,
      monthlyPrice: 799,
      yearlyPrice: 799,
      applicationLimit: 40,
      isUnlimitedApplications: false,
      jobPostLimit: 0,
      isUnlimitedJobPosts: false,
      talentSearchAccess: false,
      talentSearchLimit: null,
      viewApplicantsAccess: false,
      chatAccess: true,
      newsPostAccess: true,
      portfolioAccess: true,
      featuredProfileAccess: false,
      featuredJobAccess: false,
      isPopular: true,
      features: [
        "Browse healthcare job openings",
        "Resume uploads & management",
        "Save favourite jobs",
        "Track job applications",
        "Professional network connections",
      ],
    },
    {
      code: "job-seeker-premium",
      name: "Premium",
      audience: "JOB_SEEKER" as const,
      description: "Unlimited job applications, portfolio showcase, and featured professional profile.",
      price: 2499,
      durationMonths: 12,
      monthlyPrice: 2499,
      yearlyPrice: 2499,
      applicationLimit: 0,
      isUnlimitedApplications: true,
      jobPostLimit: 0,
      isUnlimitedJobPosts: false,
      talentSearchAccess: false,
      talentSearchLimit: null,
      viewApplicantsAccess: false,
      chatAccess: true,
      newsPostAccess: true,
      portfolioAccess: true,
      featuredProfileAccess: true,
      featuredJobAccess: false,
      isPopular: false,
      features: [
        "Browse healthcare job openings",
        "Resume uploads & management",
        "Save favourite jobs",
        "Track job applications",
        "Professional network connections",
        "Credential verification badges",
      ],
    },
    {
      code: "employer-starter",
      name: "Starter",
      audience: "EMPLOYER" as const,
      description: "Essential healthcare hiring access for clinics and smaller facilities.",
      price: 1999,
      durationMonths: 1,
      monthlyPrice: 1999,
      yearlyPrice: 1999,
      applicationLimit: 0,
      isUnlimitedApplications: false,
      jobPostLimit: 3,
      isUnlimitedJobPosts: false,
      talentSearchAccess: false,
      talentSearchLimit: null,
      viewApplicantsAccess: true,
      chatAccess: false,
      newsPostAccess: true,
      portfolioAccess: false,
      featuredProfileAccess: false,
      featuredJobAccess: false,
      isPopular: false,
      features: [
        "Create an employer profile",
        "Candidate shortlisting & interviews",
        "Save candidate shortlist",
        "Recruitment analytics dashboard",
      ],
    },
    {
      code: "employer-business",
      name: "Business",
      audience: "EMPLOYER" as const,
      description: "Multi-month hiring with talent search and direct candidate messaging.",
      price: 4999,
      durationMonths: 3,
      monthlyPrice: 4999,
      yearlyPrice: 4999,
      applicationLimit: 0,
      isUnlimitedApplications: false,
      jobPostLimit: 15,
      isUnlimitedJobPosts: false,
      talentSearchAccess: true,
      talentSearchLimit: null,
      viewApplicantsAccess: true,
      chatAccess: true,
      newsPostAccess: true,
      portfolioAccess: false,
      featuredProfileAccess: false,
      featuredJobAccess: false,
      isPopular: true,
      features: [
        "Candidate shortlisting & interviews",
        "Send job invitations",
        "Save candidate shortlist",
        "Recruitment analytics dashboard",
      ],
    },
    {
      code: "employer-enterprise",
      name: "Enterprise",
      audience: "EMPLOYER" as const,
      description: "Full-year unlimited hiring with featured jobs and talent discovery.",
      price: 14999,
      durationMonths: 12,
      monthlyPrice: 14999,
      yearlyPrice: 14999,
      applicationLimit: 0,
      isUnlimitedApplications: false,
      jobPostLimit: 0,
      isUnlimitedJobPosts: true,
      talentSearchAccess: true,
      talentSearchLimit: null,
      viewApplicantsAccess: true,
      chatAccess: true,
      newsPostAccess: true,
      portfolioAccess: false,
      featuredProfileAccess: false,
      featuredJobAccess: true,
      isPopular: false,
      features: [
        "Candidate shortlisting & interviews",
        "Send job invitations",
        "Save candidate shortlist",
        "Recruitment analytics dashboard",
        "Organization verification badge",
      ],
    },
  ];

  await prisma.membershipPlan.createMany({
    skipDuplicates: true,
    data: plans,
  });

  console.log("Master categories and membership plans seeded.");
}

async function seedSampleEmployers() {
  const demoPassword =
    process.env.DEMO_EMPLOYER_PASSWORD || "EmployerDemo@2026";
  const passwordHash = await hashPassword(demoPassword);
  const deadline = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000);
  const now = new Date();

  const sampleEmployers = [
    {
      fullName: "Dr. Thomas Kurian",
      email: "hr@stjudehospital-demo.com",
      phone: "+91 98470 11223",
      isVerified: true,
      profile: {
        organizationName: "St. Jude Multi-Specialty Hospital",
        organizationType: "Multi-Specialty Hospital",
        designation: "Medical Superintendent & HR Head",
        description:
          "450-bed NABH-accredited tertiary care hospital specializing in cardiology, critical care, neurology, and emergency medicine.",
        website: "https://stjudehospital-demo.com",
        contactEmail: "hr@stjudehospital-demo.com",
        contactPhone: "+91 484 2345678",
        address: "MG Road, Ravipuram",
        city: "Kochi",
        state: "Kerala",
        country: "India",
        pincode: "682016",
        registrationNumber: "KL-HOS-2012-0842",
        establishedYear: 2012,
        employeeCount: "201-500",
        verificationStatus: "VERIFIED" as const,
      },
      jobs: [
        {
          title: "Senior ICU Staff Nurse",
          specialty: "Critical Care",
          department: "Intensive Care Unit",
          description:
            "Manage critically ill patients in our 40-bed Cardiothoracic & Medical ICU, coordinate ventilator care, and mentor junior nursing staff.",
          jobType: "FULL_TIME" as const,
          workMode: "ON_SITE" as const,
          country: "India",
          state: "Kerala",
          city: "Kochi",
          address: "MG Road, Ravipuram, Kochi",
          experienceMin: 3,
          experienceMax: 8,
          salaryMin: 38000,
          salaryMax: 55000,
          salaryPeriod: "MONTHLY" as const,
          currency: "INR",
          showSalary: true,
          vacancies: 4,
          status: "PUBLISHED" as const,
          isFeatured: true,
          isUrgent: true,
          applicationDeadline: deadline,
          publishedAt: now,
          responsibilities: [
            "Monitor critically ill patients and titrate life-support infusions.",
            "Assist intensivists during emergency bedside procedures and intubation.",
            "Maintain accurate digital ICU charts and infection-control protocols.",
          ],
          qualifications: [
            { qualification: "B.Sc. Nursing or GNM with active Kerala Nursing Council registration", isRequired: true },
            { qualification: "BLS and ACLS certification", isRequired: true },
          ],
          skills: [
            { name: "ICU Patient Monitoring", isRequired: true },
            { name: "Ventilator Management", isRequired: true },
            { name: "Emergency Triage", isRequired: true },
          ],
        },
        {
          title: "Consultant Interventional Cardiologist",
          specialty: "Cardiology",
          department: "Cardiac Sciences",
          description:
            "Lead diagnostic and interventional cardiac procedures in our dual cath-lab unit alongside a multidisciplinary cardiac team.",
          jobType: "FULL_TIME" as const,
          workMode: "ON_SITE" as const,
          country: "India",
          state: "Kerala",
          city: "Kochi",
          address: "MG Road, Ravipuram, Kochi",
          experienceMin: 5,
          experienceMax: 15,
          salaryMin: 250000,
          salaryMax: 400000,
          salaryPeriod: "MONTHLY" as const,
          currency: "INR",
          showSalary: true,
          vacancies: 1,
          status: "PUBLISHED" as const,
          isFeatured: true,
          isUrgent: false,
          applicationDeadline: deadline,
          publishedAt: now,
          responsibilities: [
            "Perform coronary angiograms, angioplasties, and pacemaker implantations.",
            "Conduct outpatient cardiology consultations and inpatient rounds.",
          ],
          qualifications: [
            { qualification: "DM / DNB in Cardiology with valid NMC registration", isRequired: true },
          ],
          skills: [
            { name: "Interventional Cardiology", isRequired: true },
            { name: "Echocardiography", isRequired: true },
          ],
        },
      ],
    },
    {
      fullName: "Meera Nair",
      email: "talent@apexdiagnostics-demo.com",
      phone: "+91 98450 33445",
      isVerified: true,
      profile: {
        organizationName: "Apex MedCare Diagnostics & Clinics",
        organizationType: "Diagnostic Centre",
        designation: "Head of Talent Acquisition",
        description:
          "NABL-accredited diagnostic network and outpatient polyclinic chain across Bengaluru offering pathology, radiology, and preventive care.",
        website: "https://apexdiagnostics-demo.com",
        contactEmail: "talent@apexdiagnostics-demo.com",
        contactPhone: "+91 80 41234567",
        address: "100 Feet Road, Indiranagar",
        city: "Bengaluru",
        state: "Karnataka",
        country: "India",
        pincode: "560038",
        registrationNumber: "KA-DIAG-2017-1934",
        establishedYear: 2017,
        employeeCount: "51-200",
        verificationStatus: "VERIFIED" as const,
      },
      jobs: [
        {
          title: "Clinical Pharmacist",
          specialty: "Pharmacy",
          department: "Clinical Pharmacy",
          description:
            "Oversee prescription verification, patient medication counseling, and inventory compliance for our flagship outpatient polyclinic.",
          jobType: "FULL_TIME" as const,
          workMode: "ON_SITE" as const,
          country: "India",
          state: "Karnataka",
          city: "Bengaluru",
          address: "100 Feet Road, Indiranagar, Bengaluru",
          experienceMin: 2,
          experienceMax: 6,
          salaryMin: 32000,
          salaryMax: 46000,
          salaryPeriod: "MONTHLY" as const,
          currency: "INR",
          showSalary: true,
          vacancies: 2,
          status: "PUBLISHED" as const,
          isFeatured: false,
          isUrgent: false,
          applicationDeadline: deadline,
          publishedAt: now,
          responsibilities: [
            "Audit prescriptions for drug interactions and dosage accuracy.",
            "Counsel patients on chronic disease medication regimens.",
          ],
          qualifications: [
            { qualification: "B.Pharm or Pharm.D with State Pharmacy Council registration", isRequired: true },
          ],
          skills: [
            { name: "Prescription Auditing", isRequired: true },
            { name: "Inventory Management", isRequired: false },
          ],
        },
      ],
    },
    {
      fullName: "Arjun Subramanian",
      email: "careers@crescentortho-demo.com",
      phone: "+91 98401 77889",
      isVerified: false,
      profile: {
        organizationName: "Crescent Orthopedic & Trauma Centre",
        organizationType: "Specialty Clinic",
        designation: "Operations & Recruitment Manager",
        description:
          "Dedicated orthopedic surgery, joint replacement, and sports injury rehabilitation hospital serving Chennai.",
        website: "https://crescentortho-demo.com",
        contactEmail: "careers@crescentortho-demo.com",
        contactPhone: "+91 44 28159900",
        address: "Cathedral Road, Gopalapuram",
        city: "Chennai",
        state: "Tamil Nadu",
        country: "India",
        pincode: "600086",
        registrationNumber: "TN-ORT-2020-0512",
        establishedYear: 2020,
        employeeCount: "51-200",
        verificationStatus: "PENDING" as const,
      },
      jobs: [
        {
          title: "Senior Orthopedic Physiotherapist",
          specialty: "Physiotherapy",
          department: "Rehabilitation",
          description:
            "Design and deliver post-operative orthopedic and sports rehabilitation programs for joint replacement and trauma recovery patients.",
          jobType: "FULL_TIME" as const,
          workMode: "ON_SITE" as const,
          country: "India",
          state: "Tamil Nadu",
          city: "Chennai",
          address: "Cathedral Road, Gopalapuram, Chennai",
          experienceMin: 2,
          experienceMax: 7,
          salaryMin: 35000,
          salaryMax: 52000,
          salaryPeriod: "MONTHLY" as const,
          currency: "INR",
          showSalary: true,
          vacancies: 2,
          status: "PUBLISHED" as const,
          isFeatured: false,
          isUrgent: true,
          applicationDeadline: deadline,
          publishedAt: now,
          responsibilities: [
            "Conduct musculoskeletal assessments and design post-op rehab milestones.",
            "Guide patients through supervised mobility and strength therapy.",
          ],
          qualifications: [
            { qualification: "MPT (Orthopedics) or BPT with clinical trauma rehab experience", isRequired: true },
          ],
          skills: [
            { name: "Post-Op Rehabilitation", isRequired: true },
            { name: "Manual Therapy", isRequired: true },
          ],
        },
      ],
    },
  ];

  for (const item of sampleEmployers) {
    let user = await prisma.user.findUnique({
      where: { email: item.email },
      include: { employerProfile: true },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          fullName: item.fullName,
          email: item.email,
          phone: item.phone,
          passwordHash,
          role: "EMPLOYER",
          status: "ACTIVE",
          isVerified: item.isVerified,
          emailVerified: true,
          termsAcceptedAt: now,
          employerProfile: {
            create: item.profile,
          },
        },
        include: { employerProfile: true },
      });
    } else if (!user.employerProfile) {
      await prisma.employerProfile.create({
        data: {
          userId: user.id,
          ...item.profile,
        },
      });
      user = await prisma.user.findUnique({
        where: { id: user.id },
        include: { employerProfile: true },
      });
    }

    const employerProfileId = user?.employerProfile?.id;
    if (!employerProfileId) continue;

    const existingJobsCount = await prisma.job.count({
      where: { employerId: employerProfileId },
    });

    if (existingJobsCount === 0) {
      for (const job of item.jobs) {
        await prisma.job.create({
          data: {
            employerId: employerProfileId,
            title: job.title,
            specialty: job.specialty,
            department: job.department,
            description: job.description,
            jobType: job.jobType,
            workMode: job.workMode,
            country: job.country,
            state: job.state,
            city: job.city,
            address: job.address,
            experienceMin: job.experienceMin,
            experienceMax: job.experienceMax,
            salaryMin: job.salaryMin,
            salaryMax: job.salaryMax,
            salaryPeriod: job.salaryPeriod,
            currency: job.currency,
            showSalary: job.showSalary,
            vacancies: job.vacancies,
            status: job.status,
            isFeatured: job.isFeatured,
            isUrgent: job.isUrgent,
            applicationDeadline: job.applicationDeadline,
            publishedAt: job.publishedAt,
            responsibilities: {
              create: job.responsibilities.map((description, index) => ({
                description,
                sortOrder: index,
              })),
            },
            qualifications: {
              create: job.qualifications.map((q, index) => ({
                qualification: q.qualification,
                isRequired: q.isRequired,
                sortOrder: index,
              })),
            },
            skills: {
              create: job.skills.map((s) => ({
                name: s.name,
                isRequired: s.isRequired,
              })),
            },
          },
        });
      }
    }
  }

  console.log("Sample employers and published jobs seeded.");
}

async function seedSampleJobSeekers() {
  const demoPassword =
    process.env.DEMO_JOB_SEEKER_PASSWORD || "EmployeeDemo@2026";
  const passwordHash = await hashPassword(demoPassword);
  const now = new Date();

  const sampleJobSeekers = [
    {
      fullName: "Ananya Menon",
      email: "ananya.nurse-demo@d5connect.com",
      phone: "+91 98471 22334",
      isVerified: true,
      profile: {
        designation: "Senior ICU Registered Nurse",
        specialty: "Critical Care",
        professionalSummary:
          "NABH-experienced critical care nurse with 5+ years in cardiothoracic and medical ICUs, skilled in ventilator care, ACLS emergency response, and hemodynamic monitoring.",
        experienceYears: 5,
        city: "Kochi",
        state: "Kerala",
        country: "India",
        preferredLocation: "Kochi, Bengaluru",
        preferredJobType: "FULL_TIME",
        expectedSalary: 48000,
        availability: "Immediate",
        willingToRelocate: true,
        openToWork: true,
        visibleToEmployers: true,
        showContactDetails: true,
        verificationStatus: "VERIFIED" as const,
      },
    },
    {
      fullName: "Dr. Rohan Deshmukh",
      email: "rohan.cardio-demo@d5connect.com",
      phone: "+91 98204 55667",
      isVerified: true,
      profile: {
        designation: "Consultant Cardiologist",
        specialty: "Cardiology",
        professionalSummary:
          "DM Cardiology specialist with 6 years of clinical and cath-lab experience in coronary interventions, echocardiography, and preventive cardiac care.",
        experienceYears: 6,
        city: "Bengaluru",
        state: "Karnataka",
        country: "India",
        preferredLocation: "Bengaluru, Kochi, Chennai",
        preferredJobType: "FULL_TIME",
        expectedSalary: 300000,
        availability: "1 Month Notice",
        willingToRelocate: true,
        openToWork: true,
        visibleToEmployers: true,
        showContactDetails: false,
        verificationStatus: "VERIFIED" as const,
      },
    },
  ];

  for (const item of sampleJobSeekers) {
    const existing = await prisma.user.findUnique({
      where: { email: item.email },
      include: { jobSeekerProfile: true },
    });

    if (!existing) {
      await prisma.user.create({
        data: {
          fullName: item.fullName,
          email: item.email,
          phone: item.phone,
          passwordHash,
          role: "JOB_SEEKER",
          status: "ACTIVE",
          isVerified: item.isVerified,
          emailVerified: true,
          termsAcceptedAt: now,
          jobSeekerProfile: {
            create: item.profile,
          },
        },
      });
    } else if (!existing.jobSeekerProfile) {
      await prisma.jobSeekerProfile.create({
        data: {
          userId: existing.id,
          ...item.profile,
        },
      });
    }
  }

  console.log("Sample job seekers seeded.");
}

main()
  .catch((error) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

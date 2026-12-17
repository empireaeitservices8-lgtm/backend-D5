export interface EducationInput {
  id?: string;
  degree: string;
  institution: string;
  specialization?: string | null;
  graduationYear: number;
}

export interface WorkExperienceInput {
  id?: string;
  organization: string;
  designation: string;
  startDate: string;
  endDate?: string | null;
  currentlyWorking: boolean;
  responsibilities?: string | null;
}

export interface CertificationInput {
  id?: string;
  name: string;
  issuingOrganization: string;
  issueDate: string;
  expiryDate?: string | null;
}

export interface ProfessionalRegistrationInput {
  id?: string;
  councilName: string;
  registrationNumber: string;
  registrationDate: string;
  expiryDate?: string | null;
}

export interface ProfileLanguageInput {
  id?: string;
  language: string;
  proficiency: string;
}

export interface CareerPreferencesInput {
  preferredLocation?: string | null;
  preferredJobType?: string | null;
  expectedSalary?: number | null;
  availability?: string | null;
  willingToRelocate?: boolean;
}

export interface UpdateProfileInput {
  fullName?: string;
  phone?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string;
  designation?: string | null;
  specialty?: string | null;
  experienceYears?: number;
  professionalSummary?: string | null;

  education?: EducationInput[];
  workExperience?: WorkExperienceInput[];
  skills?: string[];
  certifications?: CertificationInput[];
  registrations?: ProfessionalRegistrationInput[];
  languages?: ProfileLanguageInput[];

  careerPreferences?: CareerPreferencesInput;

  visibleToEmployers?: boolean;
  showContactDetails?: boolean;
  openToWork?: boolean;
}
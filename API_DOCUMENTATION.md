# D5 Connect – Consolidated API Documentation

**Base URL:** `http://localhost:5001/api/v1`  
**Authentication:** HTTP-only signed JWT cookie (`token`) + CSRF protection header/origin check on state-changing routes.  
**Standard Success Envelope:**
```json
{
  "success": true,
  "message": "...",
  "data": {}
}
```
**Standard Error Envelope:**
```json
{
  "success": false,
  "message": "..."
}
```
**HTTP Status Codes:** `200 OK`, `201 Created`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict`, `429 Too Many Requests`, `500 Internal Server Error`.

---

## 1. Health & Public APIs (No Auth Required)

| API Name | Method | Endpoint | Description |
| :--- | :--- | :--- | :--- |
| Health Check | `GET` | `/health` | Verifies API and database connectivity |
| Home Aggregation | `GET` | `/public/home` | Returns featured jobs, employers, professionals, events, courses, news, specialties |
| Browse Published Jobs | `GET` | `/public/jobs` | Search & filter published jobs (`search`, `location`, `specialty`, `jobType`, `workMode`, `verifiedOnly`, `page`, `limit`) |
| Public Job Details | `GET` | `/public/jobs/:id` | Detailed published job view |
| Employers Directory | `GET` | `/public/employers` | Public healthcare employer directory |
| Public Employer Profile | `GET` | `/public/employers/:id` | Employer details and active published jobs |
| Professionals Directory | `GET` | `/public/professionals` | Healthcare professionals who enabled public visibility |
| Public Professional Profile | `GET` | `/public/professionals/:id` | Public professional summary, education, experience, certifications, skills |
| Public Events | `GET` | `/public/events` | Published upcoming healthcare events |
| Public Event Details | `GET` | `/public/events/:id` | Event details (excludes private meeting links) |
| Public Courses | `GET` | `/public/courses` | Published healthcare courses |
| Public Course Details | `GET` | `/public/courses/:id` | Course details & enrollment count |
| Public News | `GET` | `/public/news` | Published healthcare news articles |
| Public News Article | `GET` | `/public/news/:slug` | Full news article by slug |
| Public Master Categories | `GET` | `/public/categories` | Active specialties, departments, organization types |
| Public Membership Plans | `GET` | `/public/plans` | Active plans (`?audience=JOB_SEEKER\|EMPLOYER`) |
| Submit Contact Enquiry | `POST` | `/public/contact` | Public contact form (`{ fullName, email, enquiryType, subject, message }`) |

---

## 2. Authentication (`/auth`)

| API Name | Method | Endpoint | Auth / Role | Request Body |
| :--- | :--- | :--- | :--- | :--- |
| Register | `POST` | `/auth/register` | Public | `{ fullName, email, password, role, phone?, organizationName?, organizationType? }` |
| Login | `POST` | `/auth/login` | Public | `{ email, password, role? }` |
| Logout | `POST` | `/auth/logout` | Authenticated | — |
| Logout All Sessions | `POST` | `/auth/logout-all` | Authenticated | — |
| Current User | `GET` | `/auth/me` | Authenticated | — |
| Refresh Token | `POST` | `/auth/refresh` | Cookie | — |
| Forgot Password | `POST` | `/auth/forgot-password` | Public | `{ email }` |
| Reset Password | `POST` | `/auth/reset-password` | Public | `{ token, newPassword }` |
| Change Password | `POST` | `/auth/change-password` | Authenticated | `{ currentPassword, newPassword }` |
| Request Email Verification | `POST` | `/auth/request-verification` | Authenticated | — |
| Verify Email | `POST` | `/auth/verify-email` | Public | `{ token }` |
| Deactivate Account | `POST` | `/auth/deactivate` | Authenticated | `{ password }` |

---

## 3. Notifications, Billing & Support (Authenticated Any Role)

### Notifications (`/notifications`)
- `GET /notifications` — List user notifications + `unreadCount`
- `PATCH /notifications/:id/read` — Mark single notification read
- `PATCH /notifications/read-all` — Mark all notifications read
- `GET /notifications/preferences` — Get notification preferences
- `PUT /notifications/preferences` — Update notification preferences

### Billing & Subscriptions (`/billing`)
- `GET /billing/plans` — List active plans for user's role
- `GET /billing/subscription` — Get current subscription & backend entitlements
- `POST /billing/checkout` — Complete subscription checkout (dev test mode disabled in production unless verified webhook confirmed)
- `GET /billing/payments` — User billing & invoice history

### Support Tickets (`/support`)
- `GET /support/tickets` — List current user's tickets
- `POST /support/tickets` — Create ticket (`{ category, subject, message, priority? }`)
- `GET /support/tickets/:id` — Ticket thread
- `POST /support/tickets/:id/messages` — Reply to ticket (`{ message }`)

---

## 4. Job Seeker APIs (`Authorization: JOB_SEEKER`)

### Overview & Profile
- `GET /job-seeker/overview` — Real dashboard counts, application stats, recommended jobs, upcoming interviews & events
- `GET /job-seeker/profile` — Get full profile (returns 404 or empty defaults before setup)
- `PUT /job-seeker/profile` — Update personal info, education, experience, skills, certifications, licenses, languages, preferences, privacy settings
- `POST /job-seeker/profile/image` — Upload profile image (`multipart/form-data` field `image`, stored via Cloudinary)

### Jobs, Saved Jobs, Applications & Invitations
- `GET /job-seeker/jobs` — Search & filter published jobs
- `GET /job-seeker/jobs/:id` — Job details
- `GET /job-seeker/saved-jobs` — List saved jobs (`search`, `specialty`, `jobType`, `sort`, `page`, `limit`)
- `GET /job-seeker/saved-jobs/ids` — List saved job IDs
- `POST /job-seeker/saved-jobs/:jobId` — Save job (`409` prevented idempotently)
- `DELETE /job-seeker/saved-jobs/:jobId` — Unsave job
- `POST /job-seeker/applications` — Apply to published job (`{ jobId, coverLetter?, resumeId? }`; transactional creation + status history; prevents duplicates with `409`)
- `GET /job-seeker/applications` — List own applications (never exposes `employerNotes`)
- `GET /job-seeker/applications/:id` — Application details, status history, scheduled interviews
- `PATCH /job-seeker/applications/:id/withdraw` — Withdraw active application
- `GET /job-seeker/applications/:id/resume` — Stream archived application resume snapshot
- `GET /job-seeker/invitations` — List received invitations
- `PATCH /job-seeker/invitations/:id/respond` — Accept/decline (`{ status: "ACCEPTED"|"DECLINED", responseMessage? }`)
- `PATCH /job-seeker/invitations/:id/read` & `/job-seeker/invitations/read-all`

### Resumes & Credentials
- `GET /job-seeker/resumes` — List uploaded resumes
- `POST /job-seeker/resumes` — Upload PDF resume (max 5MB, max 5 resumes, verified PDF header)
- `PATCH /job-seeker/resumes/:id` — Rename / set default
- `PATCH /job-seeker/resumes/:id/default` — Set default resume
- `GET /job-seeker/resumes/:id/download` — Stream private PDF resume
- `DELETE /job-seeker/resumes/:id` — Delete resume (preserves snapshots attached to existing applications)
- `GET /job-seeker/credentials` — List submitted credentials
- `GET /job-seeker/credentials/summary` — Verification counts
- `POST /job-seeker/credentials` — Submit credential document (`multipart/form-data`)
- `PUT /job-seeker/credentials/:id/resubmit` — Resubmit rejected/expired credential
- `GET /job-seeker/credentials/:id/download` — Stream private verification file
- `DELETE /job-seeker/credentials/:id` — Delete pending/rejected credential

### Network, Events, Courses & Messaging
- `GET /job-seeker/network/professionals` — Discover visible professionals
- `GET /job-seeker/network/connections` — Connected professionals
- `GET /job-seeker/network/requests/received` & `/requests/sent`
- `POST /job-seeker/network/requests` — Send connection request (`{ professionalId, message? }`)
- `PATCH /job-seeker/network/requests/:id/respond` — Accept or decline
- `PATCH /job-seeker/network/requests/:id/cancel` & `DELETE /job-seeker/network/connections/:id`
- `GET /job-seeker/events`, `GET /job-seeker/events/summary`, `GET /job-seeker/events/:id`
- `POST /job-seeker/event-registrations`, `GET /job-seeker/event-registrations`, `PATCH /job-seeker/event-registrations/:id/cancel`, `GET /job-seeker/event-certificates`
- `GET /job-seeker/courses`, `POST /job-seeker/course-enrollments`, `GET /job-seeker/course-enrollments`
- `GET /job-seeker/conversations`, `/summary`, `POST /job-seeker/conversations`, `GET/POST .../messages`, `PATCH .../read`, `/read-all`

---

## 5. Employer APIs (`Authorization: EMPLOYER`)

- `GET /employer/overview` — Employer dashboard statistics & distributions
- `GET /employer/analytics` — Funnel, shortlisting/selection conversion rates, job performance
- `GET /employer/profile`, `PUT /employer/profile` — Organization profile management
- `POST /employer/profile/logo`, `POST /employer/profile/cover` — Upload organization branding
- `GET /employer/jobs/statistics`, `GET /employer/jobs`, `POST /employer/jobs`, `GET /employer/jobs/:id`, `PUT /employer/jobs/:id`, `DELETE /employer/jobs/:id`
- `PATCH /employer/jobs/:id/:action` — `publish`, `pause`, `reopen`, `close`, `archive`
- `GET /employer/applications`, `GET /employer/applications/:id`
- `PATCH /employer/applications/:id/status` — Validated stage transitions + status history
- `PATCH /employer/applications/:id/notes` — Private internal employer notes
- `GET /employer/applications/:id/resume` — Stream candidate's submitted resume snapshot
- `GET /employer/interviews`, `POST /employer/interviews`, `PATCH /employer/interviews/:id`, `PATCH /employer/interviews/:id/complete`, `PATCH /employer/interviews/:id/cancel`
- `GET /employer/talent` — Search visible professionals
- `GET /employer/saved-candidates`, `POST /employer/saved-candidates/:jobSeekerId`, `DELETE /employer/saved-candidates/:jobSeekerId`
- `GET /employer/invitations`, `POST /employer/invitations` — Send & track invitations
- `GET /employer/verification`, `POST /employer/verification`, `DELETE /employer/verification/:id`, `GET /employer/verification/:id/download`
- `GET /employer/conversations`, `/summary`, `POST`, `.../messages`, `.../read` — Direct employer-candidate messaging

---

## 6. Super Admin APIs (`Authorization: ADMIN`)

- `GET /admin/overview` — Platform totals, revenue, and recent audit activity
- `GET /admin/users`, `GET /admin/users/:id`, `PATCH /admin/users/:id/status` — User account inspection & suspension/reactivation
- `GET /admin/jobs`, `PATCH /admin/jobs/:id/moderate` — Moderate jobs, set featured flag, log reason
- `GET /admin/applications` — Platform applications oversight
- `GET /admin/credentials`, `GET /admin/credentials/:id/download`, `PATCH /admin/credentials/:id/review`
- `GET /admin/employer-verifications`, `GET /admin/employer-verifications/:id/download`, `PATCH /admin/employer-verifications/:id/review`
- `GET /admin/categories`, `POST /admin/categories`, `PATCH /admin/categories/:id`, `DELETE /admin/categories/:id`
- `GET /admin/events`, `POST /admin/events`, `PATCH /admin/events/:id`
- `GET /admin/courses`, `POST /admin/courses`, `PATCH /admin/courses/:id`
- `GET /admin/news`, `POST /admin/news`, `PATCH /admin/news/:id`
- `GET /admin/plans`, `POST /admin/plans`, `PATCH /admin/plans/:id`
- `GET /admin/subscriptions`, `GET /admin/payments`
- `GET /admin/tickets`, `POST /admin/tickets/:id/messages`, `PATCH /admin/tickets/:id`
- `GET /admin/content`, `PUT /admin/content`
- `GET /admin/settings`, `PUT /admin/settings`
- `GET /admin/audit-logs`
- `GET /admin/reports` — Summary JSON or `?format=csv` export


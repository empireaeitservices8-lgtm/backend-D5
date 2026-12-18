-- AlterTable: MembershipPlan (TiDB-safe separated ADD COLUMN and MODIFY COLUMN)
ALTER TABLE `membership_plans`
    ADD COLUMN `application_limit` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `chat_access` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `duration_months` INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN `featured_profile_access` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `is_unlimited_applications` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `is_unlimited_job_posts` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `news_post_access` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `portfolio_access` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `price` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN `talent_search_access` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `view_applicants_access` BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE `membership_plans`
    MODIFY COLUMN `job_post_limit` INTEGER NULL DEFAULT 0;

-- Fail-closed safety: never let legacy NULL job_post_limit imply unlimited implicitly
UPDATE `membership_plans`
SET `job_post_limit` = 0
WHERE `job_post_limit` IS NULL;

-- Non-destructive cleanup of E2E test plans (preserved for FK audit trail, hidden from catalog)
UPDATE `membership_plans`
SET `is_active` = false,
    `price` = `monthly_price`,
    `duration_months` = 1,
    `is_unlimited_job_posts` = false
WHERE `code` LIKE 'e2e-emp-%';

-- Reconcile unused Career Plus -> Standard and Employer Professional -> Business codes safely (TiDB-safe LEFT JOIN)
UPDATE `membership_plans` p
LEFT JOIN `membership_plans` existing ON existing.`code` = 'job-seeker-standard'
LEFT JOIN `subscriptions` s ON s.`plan_id` = p.`id`
SET p.`code` = 'job-seeker-standard',
    p.`name` = 'Standard'
WHERE p.`code` = 'job-seeker-career-plus'
  AND existing.`id` IS NULL
  AND s.`id` IS NULL;

UPDATE `membership_plans` p
LEFT JOIN `membership_plans` existing ON existing.`code` = 'employer-business'
LEFT JOIN `subscriptions` s ON s.`plan_id` = p.`id`
SET p.`code` = 'employer-business',
    p.`name` = 'Business'
WHERE p.`code` = 'employer-professional'
  AND existing.`id` IS NULL
  AND s.`id` IS NULL;

-- Backfill the 6 approved tiers explicitly
UPDATE `membership_plans`
SET `name` = 'Basic',
    `description` = 'Essential tools to start applying for verified healthcare jobs.',
    `price` = 299.00,
    `monthly_price` = 299.00,
    `yearly_price` = 299.00,
    `duration_months` = 1,
    `application_limit` = 10,
    `is_unlimited_applications` = false,
    `chat_access` = true,
    `news_post_access` = true,
    `portfolio_access` = false,
    `featured_profile_access` = false,
    `is_active` = true,
    `is_popular` = false
WHERE `code` = 'job-seeker-basic';

UPDATE `membership_plans`
SET `name` = 'Standard',
    `description` = 'Expanded job applications and public portfolio visibility for healthcare professionals.',
    `price` = 799.00,
    `monthly_price` = 799.00,
    `yearly_price` = 799.00,
    `duration_months` = 3,
    `application_limit` = 40,
    `is_unlimited_applications` = false,
    `chat_access` = true,
    `news_post_access` = true,
    `portfolio_access` = true,
    `featured_profile_access` = false,
    `is_active` = true,
    `is_popular` = true
WHERE `code` = 'job-seeker-standard';

UPDATE `membership_plans`
SET `name` = 'Premium',
    `description` = 'Unlimited job applications, portfolio showcase, and featured professional profile.',
    `price` = 2499.00,
    `monthly_price` = 2499.00,
    `yearly_price` = 2499.00,
    `duration_months` = 12,
    `application_limit` = 0,
    `is_unlimited_applications` = true,
    `chat_access` = true,
    `news_post_access` = true,
    `portfolio_access` = true,
    `featured_profile_access` = true,
    `is_active` = true,
    `is_popular` = false
WHERE `code` = 'job-seeker-premium';

UPDATE `membership_plans`
SET `name` = 'Starter',
    `description` = 'Essential healthcare hiring access for clinics and smaller facilities.',
    `price` = 1999.00,
    `monthly_price` = 1999.00,
    `yearly_price` = 1999.00,
    `duration_months` = 1,
    `job_post_limit` = 3,
    `is_unlimited_job_posts` = false,
    `view_applicants_access` = true,
    `talent_search_access` = false,
    `talent_search_limit` = NULL,
    `chat_access` = false,
    `news_post_access` = true,
    `featured_job_access` = false,
    `is_active` = true,
    `is_popular` = false
WHERE `code` = 'employer-starter';

UPDATE `membership_plans`
SET `name` = 'Business',
    `description` = 'Multi-month hiring with talent search and direct candidate messaging.',
    `price` = 4999.00,
    `monthly_price` = 4999.00,
    `yearly_price` = 4999.00,
    `duration_months` = 3,
    `job_post_limit` = 15,
    `is_unlimited_job_posts` = false,
    `view_applicants_access` = true,
    `talent_search_access` = true,
    `talent_search_limit` = NULL,
    `chat_access` = true,
    `news_post_access` = true,
    `featured_job_access` = false,
    `is_active` = true,
    `is_popular` = true
WHERE `code` = 'employer-business';

UPDATE `membership_plans`
SET `name` = 'Enterprise',
    `description` = 'Full-year unlimited hiring with featured jobs, talent search, and priority capabilities.',
    `price` = 14999.00,
    `monthly_price` = 14999.00,
    `yearly_price` = 14999.00,
    `duration_months` = 12,
    `job_post_limit` = 0,
    `is_unlimited_job_posts` = true,
    `view_applicants_access` = true,
    `talent_search_access` = true,
    `talent_search_limit` = NULL,
    `chat_access` = true,
    `news_post_access` = true,
    `featured_job_access` = true,
    `is_active` = true,
    `is_popular` = false
WHERE `code` = 'employer-enterprise';

-- Deactivate legacy codes only if they could not be renamed safely
UPDATE `membership_plans`
SET `is_active` = false
WHERE `code` IN ('job-seeker-career-plus', 'employer-professional');

-- AlterTable: Payment idempotency
ALTER TABLE `payments`
    ADD COLUMN `idempotency_key` VARCHAR(128) NULL;

-- AlterTable: Subscription snapshots, test isolation & atomic counters (TiDB-safe separated ADD and MODIFY)
ALTER TABLE `subscriptions`
    ADD COLUMN `application_limit_snapshot` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `applications_used` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `chat_access_snapshot` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `duration_months_snapshot` INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN `featured_job_access_snapshot` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `featured_profile_access_snapshot` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `is_test_subscription` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `is_unlimited_applications_snapshot` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `is_unlimited_job_posts_snapshot` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `job_post_limit_snapshot` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `job_posts_reserved` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `job_posts_used` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `news_post_access_snapshot` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `plan_code_snapshot` VARCHAR(80) NOT NULL DEFAULT '',
    ADD COLUMN `plan_name_snapshot` VARCHAR(150) NOT NULL DEFAULT '',
    ADD COLUMN `portfolio_access_snapshot` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `price_snapshot` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN `renewal_of_subscription_id` CHAR(36) NULL,
    ADD COLUMN `revoked_at` DATETIME(3) NULL,
    ADD COLUMN `talent_search_access_snapshot` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `talent_search_limit_snapshot` INTEGER NULL,
    ADD COLUMN `view_applicants_access_snapshot` BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE `subscriptions`
    MODIFY COLUMN `billing_cycle` VARCHAR(30) NOT NULL;

-- Backfill existing subscriptions cleanly (preserve purchased limits; isolate test payments)
UPDATE `subscriptions` s
JOIN `membership_plans` p ON p.`id` = s.`plan_id`
SET
    s.`plan_code_snapshot` = p.`code`,
    s.`plan_name_snapshot` = p.`name`,
    s.`duration_months_snapshot` = CASE WHEN s.`billing_cycle` = 'yearly' THEN 12 ELSE p.`duration_months` END,
    s.`price_snapshot` = s.`price_paid`,
    s.`application_limit_snapshot` = p.`application_limit`,
    s.`is_unlimited_applications_snapshot` = p.`is_unlimited_applications`,
    s.`job_post_limit_snapshot` = COALESCE(p.`job_post_limit`, 0),
    s.`is_unlimited_job_posts_snapshot` = p.`is_unlimited_job_posts`,
    s.`talent_search_access_snapshot` = p.`talent_search_access`,
    s.`talent_search_limit_snapshot` = p.`talent_search_limit`,
    s.`view_applicants_access_snapshot` = p.`view_applicants_access`,
    s.`chat_access_snapshot` = p.`chat_access`,
    s.`news_post_access_snapshot` = p.`news_post_access`,
    s.`portfolio_access_snapshot` = p.`portfolio_access`,
    s.`featured_profile_access_snapshot` = p.`featured_profile_access`,
    s.`featured_job_access_snapshot` = p.`featured_job_access`,
    s.`is_test_subscription` = EXISTS (
        SELECT 1 FROM `payments` pay
        WHERE pay.`subscription_id` = s.`id`
          AND (pay.`is_test_payment` = true OR pay.`provider` = 'TEST_GATEWAY')
    );

-- CreateTable: JobQuotaReservation
CREATE TABLE `job_quota_reservations` (
    `id` CHAR(36) NOT NULL,
    `job_id` CHAR(36) NOT NULL,
    `subscription_id` CHAR(36) NOT NULL,
    `attempt_number` INTEGER NOT NULL DEFAULT 1,
    `status` ENUM('RESERVED', 'FINALIZED', 'RELEASED') NOT NULL DEFAULT 'RESERVED',
    `active_lock_key` CHAR(36) NULL,
    `reserved_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finalized_at` DATETIME(3) NULL,
    `released_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `job_quota_reservations_active_lock_key_key`(`active_lock_key`),
    INDEX `job_quota_reservations_job_id_status_idx`(`job_id`, `status`),
    INDEX `job_quota_reservations_subscription_id_status_idx`(`subscription_id`, `status`),
    UNIQUE INDEX `job_quota_reservations_job_id_attempt_number_key`(`job_id`, `attempt_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `payments_idempotency_key_key` ON `payments`(`idempotency_key`);

-- CreateIndex
CREATE INDEX `subscriptions_user_id_status_ends_at_idx` ON `subscriptions`(`user_id`, `status`, `ends_at`);

-- AddForeignKey
ALTER TABLE `job_quota_reservations` ADD CONSTRAINT `job_quota_reservations_job_id_fkey` FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `job_quota_reservations` ADD CONSTRAINT `job_quota_reservations_subscription_id_fkey` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


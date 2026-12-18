-- CreateTable
CREATE TABLE `portfolio_items` (
    `id` CHAR(36) NOT NULL,
    `job_seeker_id` CHAR(36) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `category` VARCHAR(100) NULL,
    `description` TEXT NOT NULL,
    `url` VARCHAR(500) NULL,
    `is_published` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `portfolio_items_job_seeker_id_is_published_sort_order_idx`(`job_seeker_id`, `is_published`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `professional_reviews` (
    `id` CHAR(36) NOT NULL,
    `job_seeker_id` CHAR(36) NOT NULL,
    `employer_id` CHAR(36) NOT NULL,
    `application_id` CHAR(36) NULL,
    `rating` INTEGER NOT NULL,
    `comment` TEXT NULL,
    `status` ENUM('PUBLISHED', 'HIDDEN', 'REMOVED') NOT NULL DEFAULT 'PUBLISHED',
    `moderated_by_admin_id` CHAR(36) NULL,
    `moderation_reason` TEXT NULL,
    `moderated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `professional_reviews_job_seeker_id_status_created_at_idx`(`job_seeker_id`, `status`, `created_at`),
    INDEX `professional_reviews_status_created_at_idx`(`status`, `created_at`),
    UNIQUE INDEX `professional_reviews_job_seeker_id_employer_id_key`(`job_seeker_id`, `employer_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review_reports` (
    `id` CHAR(36) NOT NULL,
    `review_id` CHAR(36) NOT NULL,
    `reporter_user_id` CHAR(36) NOT NULL,
    `reason` ENUM('SPAM', 'HARASSMENT', 'INAPPROPRIATE_CONTENT', 'SCAM_OR_FRAUD', 'IMPERSONATION', 'OTHER') NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('OPEN', 'DISMISSED', 'ACTION_TAKEN') NOT NULL DEFAULT 'OPEN',
    `reviewed_by_admin_id` CHAR(36) NULL,
    `admin_notes` TEXT NULL,
    `reviewed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `review_reports_status_created_at_idx`(`status`, `created_at`),
    INDEX `review_reports_review_id_idx`(`review_id`),
    UNIQUE INDEX `review_reports_review_id_reporter_user_id_key`(`review_id`, `reporter_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `portfolio_items` ADD CONSTRAINT `portfolio_items_job_seeker_id_fkey` FOREIGN KEY (`job_seeker_id`) REFERENCES `job_seeker_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `professional_reviews` ADD CONSTRAINT `professional_reviews_job_seeker_id_fkey` FOREIGN KEY (`job_seeker_id`) REFERENCES `job_seeker_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `professional_reviews` ADD CONSTRAINT `professional_reviews_employer_id_fkey` FOREIGN KEY (`employer_id`) REFERENCES `employer_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `professional_reviews` ADD CONSTRAINT `professional_reviews_moderated_by_admin_id_fkey` FOREIGN KEY (`moderated_by_admin_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `review_reports` ADD CONSTRAINT `review_reports_review_id_fkey` FOREIGN KEY (`review_id`) REFERENCES `professional_reviews`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `review_reports` ADD CONSTRAINT `review_reports_reporter_user_id_fkey` FOREIGN KEY (`reporter_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `review_reports` ADD CONSTRAINT `review_reports_reviewed_by_admin_id_fkey` FOREIGN KEY (`reviewed_by_admin_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


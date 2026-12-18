-- Phase 9 (Healthcare News Workflows) & Phase 10 (Events/Courses Organizer Submission, Moderation & Idempotent Reminders)
-- Non-destructive & TiDB Serverless compatible (separated statements)

ALTER TABLE `events` MODIFY COLUMN `category` ENUM('CONFERENCE', 'WORKSHOP', 'WEBINAR', 'COURSE', 'JOB_FAIR', 'HEALTH_FAIR', 'SHORT_COURSE') NOT NULL;
ALTER TABLE `events` MODIFY COLUMN `status` ENUM('DRAFT', 'PUBLISHED', 'CANCELLED', 'PENDING_APPROVAL', 'REJECTED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT';

ALTER TABLE `courses` MODIFY COLUMN `status` ENUM('DRAFT', 'PUBLISHED', 'CANCELLED', 'PENDING_APPROVAL', 'REJECTED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT';

ALTER TABLE `news_articles` MODIFY COLUMN `status` ENUM('DRAFT', 'PUBLISHED', 'CANCELLED', 'PENDING_APPROVAL', 'REJECTED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT';

ALTER TABLE `news_articles` ADD COLUMN `author_user_id` CHAR(36) NULL;
ALTER TABLE `news_articles` ADD COLUMN `author_designation` VARCHAR(150) NULL;
ALTER TABLE `news_articles` ADD COLUMN `is_pinned` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `news_articles` ADD COLUMN `view_count` INT NOT NULL DEFAULT 0;
ALTER TABLE `news_articles` ADD COLUMN `submitted_at` DATETIME(3) NULL;
ALTER TABLE `news_articles` ADD COLUMN `scheduled_at` DATETIME(3) NULL;
ALTER TABLE `news_articles` ADD COLUMN `reviewed_at` DATETIME(3) NULL;
ALTER TABLE `news_articles` ADD COLUMN `reviewed_by_admin_id` CHAR(36) NULL;
ALTER TABLE `news_articles` ADD COLUMN `rejection_reason` TEXT NULL;

CREATE INDEX `news_articles_status_scheduled_at_idx` ON `news_articles`(`status`, `scheduled_at`);
CREATE INDEX `news_articles_author_user_id_status_idx` ON `news_articles`(`author_user_id`, `status`);
ALTER TABLE `news_articles` ADD CONSTRAINT `news_articles_author_user_id_fkey` FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `news_bookmarks` (
    `id` CHAR(36) NOT NULL,
    `article_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `news_bookmarks_article_id_user_id_key`(`article_id`, `user_id`),
    INDEX `news_bookmarks_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `news_bookmarks` ADD CONSTRAINT `news_bookmarks_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `news_articles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `news_bookmarks` ADD CONSTRAINT `news_bookmarks_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `news_article_views` (
    `id` CHAR(36) NOT NULL,
    `article_id` CHAR(36) NOT NULL,
    `viewer_key` VARCHAR(120) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `news_article_views_article_id_viewer_key_key`(`article_id`, `viewer_key`),
    INDEX `news_article_views_article_id_idx`(`article_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `news_article_views` ADD CONSTRAINT `news_article_views_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `news_articles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `events` ADD COLUMN `organizer_user_id` CHAR(36) NULL;
ALTER TABLE `events` ADD COLUMN `registration_deadline` DATETIME(3) NULL;
ALTER TABLE `events` ADD COLUMN `submitted_at` DATETIME(3) NULL;
ALTER TABLE `events` ADD COLUMN `reviewed_at` DATETIME(3) NULL;
ALTER TABLE `events` ADD COLUMN `reviewed_by_admin_id` CHAR(36) NULL;
ALTER TABLE `events` ADD COLUMN `rejection_reason` TEXT NULL;
ALTER TABLE `events` ADD COLUMN `cancellation_reason` TEXT NULL;
ALTER TABLE `events` ADD COLUMN `cancelled_at` DATETIME(3) NULL;
ALTER TABLE `events` ADD COLUMN `archived_at` DATETIME(3) NULL;

CREATE INDEX `events_organizer_user_id_status_idx` ON `events`(`organizer_user_id`, `status`);
ALTER TABLE `events` ADD CONSTRAINT `events_organizer_user_id_fkey` FOREIGN KEY (`organizer_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `event_reminder_logs` (
    `id` CHAR(36) NOT NULL,
    `event_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `reminder_type` VARCHAR(40) NOT NULL,
    `sent_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `event_reminder_logs_event_id_user_id_reminder_type_key`(`event_id`, `user_id`, `reminder_type`),
    INDEX `event_reminder_logs_event_id_idx`(`event_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `event_reminder_logs` ADD CONSTRAINT `event_reminder_logs_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `event_reminder_logs` ADD CONSTRAINT `event_reminder_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `courses` ADD COLUMN `organizer_user_id` CHAR(36) NULL;
ALTER TABLE `courses` ADD COLUMN `submitted_at` DATETIME(3) NULL;
ALTER TABLE `courses` ADD COLUMN `reviewed_at` DATETIME(3) NULL;
ALTER TABLE `courses` ADD COLUMN `reviewed_by_admin_id` CHAR(36) NULL;
ALTER TABLE `courses` ADD COLUMN `rejection_reason` TEXT NULL;

CREATE INDEX `courses_organizer_user_id_status_idx` ON `courses`(`organizer_user_id`, `status`);
ALTER TABLE `courses` ADD CONSTRAINT `courses_organizer_user_id_fkey` FOREIGN KEY (`organizer_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


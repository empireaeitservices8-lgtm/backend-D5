-- CreateTable
CREATE TABLE `network_groups` (
    `id` CHAR(36) NOT NULL,
    `slug` VARCHAR(120) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `specialty` VARCHAR(120) NOT NULL,
    `description` TEXT NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_by_admin_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `network_groups_slug_key`(`slug`),
    INDEX `network_groups_is_active_specialty_idx`(`is_active`, `specialty`),
    INDEX `network_groups_name_idx`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `network_group_members` (
    `id` CHAR(36) NOT NULL,
    `group_id` CHAR(36) NOT NULL,
    `job_seeker_id` CHAR(36) NOT NULL,
    `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `network_group_members_job_seeker_id_idx`(`job_seeker_id`),
    INDEX `network_group_members_group_id_joined_at_idx`(`group_id`, `joined_at`),
    UNIQUE INDEX `network_group_members_group_id_job_seeker_id_key`(`group_id`, `job_seeker_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `network_posts` (
    `id` CHAR(36) NOT NULL,
    `author_profile_id` CHAR(36) NOT NULL,
    `group_id` CHAR(36) NULL,
    `shared_from_post_id` CHAR(36) NULL,
    `content` TEXT NOT NULL,
    `image_url` TEXT NULL,
    `status` ENUM('PUBLISHED', 'HIDDEN', 'REMOVED') NOT NULL DEFAULT 'PUBLISHED',
    `moderation_reason` TEXT NULL,
    `moderated_by_admin_id` CHAR(36) NULL,
    `moderated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `network_posts_status_group_id_created_at_idx`(`status`, `group_id`, `created_at`),
    INDEX `network_posts_author_profile_id_status_created_at_idx`(`author_profile_id`, `status`, `created_at`),
    INDEX `network_posts_shared_from_post_id_idx`(`shared_from_post_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `network_post_likes` (
    `id` CHAR(36) NOT NULL,
    `post_id` CHAR(36) NOT NULL,
    `job_seeker_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `network_post_likes_job_seeker_id_idx`(`job_seeker_id`),
    UNIQUE INDEX `network_post_likes_post_id_job_seeker_id_key`(`post_id`, `job_seeker_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `network_post_comments` (
    `id` CHAR(36) NOT NULL,
    `post_id` CHAR(36) NOT NULL,
    `author_profile_id` CHAR(36) NOT NULL,
    `content` TEXT NOT NULL,
    `status` ENUM('PUBLISHED', 'HIDDEN', 'REMOVED') NOT NULL DEFAULT 'PUBLISHED',
    `moderation_reason` TEXT NULL,
    `moderated_by_admin_id` CHAR(36) NULL,
    `moderated_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `network_post_comments_post_id_status_created_at_idx`(`post_id`, `status`, `created_at`),
    INDEX `network_post_comments_author_profile_id_idx`(`author_profile_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `network_content_reports` (
    `id` CHAR(36) NOT NULL,
    `target_type` ENUM('POST', 'COMMENT') NOT NULL,
    `post_id` CHAR(36) NULL,
    `comment_id` CHAR(36) NULL,
    `reporter_user_id` CHAR(36) NOT NULL,
    `reason` ENUM('SPAM', 'HARASSMENT', 'INAPPROPRIATE_CONTENT', 'SCAM_OR_FRAUD', 'IMPERSONATION', 'OTHER') NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('OPEN', 'DISMISSED', 'ACTION_TAKEN') NOT NULL DEFAULT 'OPEN',
    `reviewed_by_admin_id` CHAR(36) NULL,
    `admin_notes` TEXT NULL,
    `reviewed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `network_content_reports_status_created_at_idx`(`status`, `created_at`),
    INDEX `network_content_reports_post_id_idx`(`post_id`),
    INDEX `network_content_reports_comment_id_idx`(`comment_id`),
    UNIQUE INDEX `network_content_reports_post_id_reporter_user_id_key`(`post_id`, `reporter_user_id`),
    UNIQUE INDEX `network_content_reports_comment_id_reporter_user_id_key`(`comment_id`, `reporter_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `network_groups` ADD CONSTRAINT `network_groups_created_by_admin_id_fkey` FOREIGN KEY (`created_by_admin_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_group_members` ADD CONSTRAINT `network_group_members_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `network_groups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_group_members` ADD CONSTRAINT `network_group_members_job_seeker_id_fkey` FOREIGN KEY (`job_seeker_id`) REFERENCES `job_seeker_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_posts` ADD CONSTRAINT `network_posts_author_profile_id_fkey` FOREIGN KEY (`author_profile_id`) REFERENCES `job_seeker_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_posts` ADD CONSTRAINT `network_posts_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `network_groups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_posts` ADD CONSTRAINT `network_posts_shared_from_post_id_fkey` FOREIGN KEY (`shared_from_post_id`) REFERENCES `network_posts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_posts` ADD CONSTRAINT `network_posts_moderated_by_admin_id_fkey` FOREIGN KEY (`moderated_by_admin_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_post_likes` ADD CONSTRAINT `network_post_likes_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `network_posts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_post_likes` ADD CONSTRAINT `network_post_likes_job_seeker_id_fkey` FOREIGN KEY (`job_seeker_id`) REFERENCES `job_seeker_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_post_comments` ADD CONSTRAINT `network_post_comments_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `network_posts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_post_comments` ADD CONSTRAINT `network_post_comments_author_profile_id_fkey` FOREIGN KEY (`author_profile_id`) REFERENCES `job_seeker_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_post_comments` ADD CONSTRAINT `network_post_comments_moderated_by_admin_id_fkey` FOREIGN KEY (`moderated_by_admin_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_content_reports` ADD CONSTRAINT `network_content_reports_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `network_posts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_content_reports` ADD CONSTRAINT `network_content_reports_comment_id_fkey` FOREIGN KEY (`comment_id`) REFERENCES `network_post_comments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_content_reports` ADD CONSTRAINT `network_content_reports_reporter_user_id_fkey` FOREIGN KEY (`reporter_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `network_content_reports` ADD CONSTRAINT `network_content_reports_reviewed_by_admin_id_fkey` FOREIGN KEY (`reviewed_by_admin_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


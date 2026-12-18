-- AlterTable
ALTER TABLE `users` ADD COLUMN `phone_verified` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `phone_verified_at` DATETIME(3) NULL,
    ADD COLUMN `verified_phone` VARCHAR(20) NULL,
    MODIFY `email` VARCHAR(255) NULL,
    MODIFY `password_hash` VARCHAR(255) NULL;

-- CreateTable
CREATE TABLE `otp_challenges` (
    `id` CHAR(36) NOT NULL,
    `phone` VARCHAR(20) NOT NULL,
    `role` ENUM('JOB_SEEKER', 'EMPLOYER', 'ADMIN') NOT NULL,
    `purpose` ENUM('AUTH', 'LINK_PHONE') NOT NULL DEFAULT 'AUTH',
    `user_id` CHAR(36) NULL,
    `otp_hash` CHAR(64) NOT NULL,
    `provider` VARCHAR(30) NOT NULL,
    `provider_ref` VARCHAR(150) NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `resend_available_at` DATETIME(3) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `max_attempts` INTEGER NOT NULL DEFAULT 5,
    `resend_count` INTEGER NOT NULL DEFAULT 0,
    `verified_at` DATETIME(3) NULL,
    `registration_token_hash` CHAR(64) NULL,
    `registration_token_expires_at` DATETIME(3) NULL,
    `consumed_at` DATETIME(3) NULL,
    `superseded_at` DATETIME(3) NULL,
    `ip_address` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `otp_challenges_registration_token_hash_key`(`registration_token_hash`),
    INDEX `otp_challenges_phone_purpose_created_at_idx`(`phone`, `purpose`, `created_at`),
    INDEX `otp_challenges_user_id_idx`(`user_id`),
    INDEX `otp_challenges_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `users_verified_phone_key` ON `users`(`verified_phone`);

-- CreateIndex
CREATE INDEX `users_phone_idx` ON `users`(`phone`);

-- AddForeignKey
ALTER TABLE `otp_challenges` ADD CONSTRAINT `otp_challenges_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

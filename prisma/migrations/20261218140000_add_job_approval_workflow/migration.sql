-- AlterEnum
ALTER TABLE `jobs` MODIFY COLUMN `status` ENUM('DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'PUBLISHED', 'PAUSED', 'CLOSED', 'EXPIRED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT';

-- AlterEnum
ALTER TABLE `job_moderation_logs` MODIFY COLUMN `previous_status` ENUM('DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'PUBLISHED', 'PAUSED', 'CLOSED', 'EXPIRED', 'ARCHIVED') NOT NULL;

-- AlterEnum
ALTER TABLE `job_moderation_logs` MODIFY COLUMN `new_status` ENUM('DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'PUBLISHED', 'PAUSED', 'CLOSED', 'EXPIRED', 'ARCHIVED') NOT NULL;

-- AlterTable
ALTER TABLE `jobs` ADD COLUMN `submitted_at` DATETIME(3) NULL;
ALTER TABLE `jobs` ADD COLUMN `reviewed_at` DATETIME(3) NULL;
ALTER TABLE `jobs` ADD COLUMN `reviewed_by_admin_id` CHAR(36) NULL;
ALTER TABLE `jobs` ADD COLUMN `rejection_reason` TEXT NULL;
ALTER TABLE `jobs` ADD COLUMN `approval_type` ENUM('INITIAL', 'MATERIAL_EDIT') NULL;

-- CreateIndex
CREATE INDEX `jobs_status_submitted_at_idx` ON `jobs`(`status`, `submitted_at`);


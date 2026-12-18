-- CreateTable
CREATE TABLE `job_application_credentials` (
    `id` CHAR(36) NOT NULL,
    `application_id` CHAR(36) NOT NULL,
    `credential_id` CHAR(36) NULL,
    `credential_type_snapshot` ENUM('EDUCATIONAL_QUALIFICATION', 'MEDICAL_COUNCIL_REGISTRATION', 'NURSING_COUNCIL_REGISTRATION', 'PROFESSIONAL_LICENSE', 'EXPERIENCE_CERTIFICATE', 'TRAINING_CERTIFICATE', 'OTHER') NOT NULL,
    `title_snapshot` VARCHAR(255) NOT NULL,
    `issuing_authority_snapshot` VARCHAR(255) NOT NULL,
    `registration_number_snapshot` VARCHAR(120) NOT NULL,
    `file_name_snapshot` VARCHAR(255) NOT NULL,
    `storage_path_snapshot` VARCHAR(500) NOT NULL,
    `mime_type_snapshot` VARCHAR(100) NOT NULL,
    `file_size_snapshot` INTEGER NOT NULL,
    `verification_status_snapshot` ENUM('PENDING', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED') NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `job_application_credentials_application_id_idx`(`application_id`),
    INDEX `job_application_credentials_credential_id_idx`(`credential_id`),
    UNIQUE INDEX `job_application_credentials_application_id_credential_id_key`(`application_id`, `credential_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `saved_talent_searches` (
    `id` CHAR(36) NOT NULL,
    `employer_id` CHAR(36) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `criteria` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    INDEX `saved_talent_searches_employer_id_updated_at_idx`(`employer_id`, `updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `job_application_credentials` ADD CONSTRAINT `job_application_credentials_application_id_fkey` FOREIGN KEY (`application_id`) REFERENCES `job_applications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `job_application_credentials` ADD CONSTRAINT `job_application_credentials_credential_id_fkey` FOREIGN KEY (`credential_id`) REFERENCES `credential_documents`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `saved_talent_searches` ADD CONSTRAINT `saved_talent_searches_employer_id_fkey` FOREIGN KEY (`employer_id`) REFERENCES `employer_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


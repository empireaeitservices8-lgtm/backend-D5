-- Phase 8: Advanced Messaging (Presence, Message Idempotency & Private Attachments)
-- TiDB Serverless compatible: separated single-change statements where required

ALTER TABLE `users` ADD COLUMN `last_active_at` DATETIME(3) NULL;

ALTER TABLE `messages` ADD COLUMN `client_message_id` VARCHAR(64) NULL;
ALTER TABLE `messages` ADD COLUMN `attachment_name` VARCHAR(255) NULL;
ALTER TABLE `messages` ADD COLUMN `attachment_path` VARCHAR(500) NULL;
ALTER TABLE `messages` ADD COLUMN `attachment_mime_type` VARCHAR(120) NULL;
ALTER TABLE `messages` ADD COLUMN `attachment_size_bytes` INT NULL;

CREATE UNIQUE INDEX `messages_conversation_id_sender_user_id_client_message_id_key`
  ON `messages`(`conversation_id`, `sender_user_id`, `client_message_id`);


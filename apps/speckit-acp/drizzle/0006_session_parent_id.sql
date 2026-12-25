ALTER TABLE `agent_sessions` ADD COLUMN `parent_session_id` text;
--> statement-breakpoint
CREATE INDEX `agent_sessions_parent_session_idx` ON `agent_sessions` (`parent_session_id`);

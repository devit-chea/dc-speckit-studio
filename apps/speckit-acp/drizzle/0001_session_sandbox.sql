ALTER TABLE `agent_sessions` ADD `sandbox_name` text;--> statement-breakpoint
ALTER TABLE `agent_sessions` ADD `sandbox_mode` text;--> statement-breakpoint
ALTER TABLE `agent_sessions` ADD `sandbox_status` text;--> statement-breakpoint
ALTER TABLE `agent_sessions` ADD `sandbox_policy` text;--> statement-breakpoint
ALTER TABLE `agent_sessions` ADD `export_branch` text;--> statement-breakpoint
ALTER TABLE `agent_sessions` ADD `export_commit` text;--> statement-breakpoint
ALTER TABLE `agent_sessions` ADD `exported_at` integer;--> statement-breakpoint
CREATE INDEX `agent_sessions_sandbox_name_idx` ON `agent_sessions` (`sandbox_name`);
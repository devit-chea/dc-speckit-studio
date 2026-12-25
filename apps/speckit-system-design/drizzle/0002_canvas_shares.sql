CREATE TABLE `sd_canvas_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`default_view_id` text,
	`label` text,
	`token_hash` text NOT NULL,
	`token_value` text,
	`password_hash` text,
	`created_by` text DEFAULT 'api-key' NOT NULL,
	`expires_at` text,
	`revoked_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`default_view_id`) REFERENCES `sd_views`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_canvas_shares_token_hash_uq` ON `sd_canvas_shares` (`token_hash`);
--> statement-breakpoint
CREATE INDEX `sd_canvas_shares_project_created_idx` ON `sd_canvas_shares` (`project_id`,`created_at` DESC);
--> statement-breakpoint
CREATE TABLE `sd_canvas_share_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`share_id` text NOT NULL,
	`session_token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`share_id`) REFERENCES `sd_canvas_shares`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_canvas_share_sessions_token_hash_uq` ON `sd_canvas_share_sessions` (`session_token_hash`);
--> statement-breakpoint
CREATE INDEX `sd_canvas_share_sessions_share_idx` ON `sd_canvas_share_sessions` (`share_id`);
--> statement-breakpoint
CREATE INDEX `sd_canvas_share_sessions_expires_idx` ON `sd_canvas_share_sessions` (`expires_at`);

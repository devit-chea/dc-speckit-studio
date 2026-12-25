CREATE TABLE `session_interactions` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`kind` text NOT NULL,
	`tool_call_id` text,
	`turn_index` integer DEFAULT 0 NOT NULL,
	`seq_order` integer NOT NULL,
	`request_json` text NOT NULL,
	`resolution_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `agent_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `session_interactions_session_order_idx` ON `session_interactions` (`session_id`,`seq_order`);--> statement-breakpoint
CREATE INDEX `session_interactions_session_tool_call_idx` ON `session_interactions` (`session_id`,`tool_call_id`);
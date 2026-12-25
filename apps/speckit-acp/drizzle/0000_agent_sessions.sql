CREATE TABLE `agent_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`agent_id` text NOT NULL,
	`agent_session_id` text NOT NULL,
	`cwd` text NOT NULL,
	`has_speckit_tools` integer DEFAULT false NOT NULL,
	`title` text,
	`is_title_custom` integer DEFAULT false NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'starting' NOT NULL,
	`end_reason` text,
	`turn_count` integer DEFAULT 0 NOT NULL,
	`can_load` integer NOT NULL,
	`can_resume` integer NOT NULL,
	`can_delete` integer NOT NULL,
	`agent_info` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`last_activity_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `agent_sessions_project_activity_idx` ON `agent_sessions` (`project_id`,"last_activity_at" desc);--> statement-breakpoint
CREATE UNIQUE INDEX `agent_sessions_agent_conversation_uq` ON `agent_sessions` (`agent_id`,`agent_session_id`);
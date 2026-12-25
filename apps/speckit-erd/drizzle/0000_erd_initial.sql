CREATE TABLE `erd_columns` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`table_id` text NOT NULL,
	`name` text NOT NULL,
	`data_type` text NOT NULL,
	`length` integer,
	`precision` integer,
	`scale` integer,
	`is_primary_key` integer DEFAULT false NOT NULL,
	`pk_order` integer,
	`is_nullable` integer DEFAULT true NOT NULL,
	`is_unique` integer DEFAULT false NOT NULL,
	`is_auto_increment` integer DEFAULT false NOT NULL,
	`default_value` text,
	`note` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`table_id`) REFERENCES `erd_tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `erd_columns_table_order_idx` ON `erd_columns` (`table_id`,`sort_order`);--> statement-breakpoint
CREATE UNIQUE INDEX `erd_columns_table_name_uq` ON `erd_columns` (`table_id`,`name`);--> statement-breakpoint
CREATE INDEX `erd_columns_project_name_idx` ON `erd_columns` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `erd_constraints` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`table_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'check' NOT NULL,
	`expression` text DEFAULT '' NOT NULL,
	`column_ids_json` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`table_id`) REFERENCES `erd_tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `erd_constraints_table_idx` ON `erd_constraints` (`table_id`);--> statement-breakpoint
CREATE TABLE `erd_conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`gateway_session_id` text,
	`harness_session_id` text,
	`agent_id` text,
	`agent_label` text,
	`title` text DEFAULT 'New Chat' NOT NULL,
	`default_scope` text DEFAULT 'active_diagram' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`last_activity_at` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `erd_conversations_project_activity_idx` ON `erd_conversations` (`project_id`,`is_archived`,"last_activity_at" desc);--> statement-breakpoint
CREATE UNIQUE INDEX `erd_conversations_gateway_session_uq` ON `erd_conversations` (`gateway_session_id`);--> statement-breakpoint
CREATE INDEX `erd_conversations_harness_session_idx` ON `erd_conversations` (`project_id`,`harness_session_id`);--> statement-breakpoint
CREATE TABLE `erd_diagram_frames` (
	`id` text PRIMARY KEY NOT NULL,
	`diagram_id` text NOT NULL,
	`project_id` text NOT NULL,
	`domain_id` text,
	`label` text NOT NULL,
	`color_token` text DEFAULT 'blue' NOT NULL,
	`x` real DEFAULT 0 NOT NULL,
	`y` real DEFAULT 0 NOT NULL,
	`width` real DEFAULT 320 NOT NULL,
	`height` real DEFAULT 240 NOT NULL,
	`collapsed` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`diagram_id`) REFERENCES `erd_diagrams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`domain_id`) REFERENCES `erd_domains`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `erd_diagram_frames_diagram_idx` ON `erd_diagram_frames` (`diagram_id`);--> statement-breakpoint
CREATE TABLE `erd_diagram_nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`diagram_id` text NOT NULL,
	`project_id` text NOT NULL,
	`table_id` text NOT NULL,
	`x` real DEFAULT 0 NOT NULL,
	`y` real DEFAULT 0 NOT NULL,
	`collapsed` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`diagram_id`) REFERENCES `erd_diagrams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`table_id`) REFERENCES `erd_tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `erd_diagram_nodes_diagram_table_uq` ON `erd_diagram_nodes` (`diagram_id`,`table_id`);--> statement-breakpoint
CREATE TABLE `erd_diagram_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`diagram_id` text NOT NULL,
	`project_id` text NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`color_token` text DEFAULT 'amber' NOT NULL,
	`x` real DEFAULT 0 NOT NULL,
	`y` real DEFAULT 0 NOT NULL,
	`width` real DEFAULT 210 NOT NULL,
	`height` real DEFAULT 100 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`diagram_id`) REFERENCES `erd_diagrams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `erd_diagram_notes_diagram_idx` ON `erd_diagram_notes` (`diagram_id`);--> statement-breakpoint
CREATE TABLE `erd_diagrams` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`mode` text DEFAULT 'overview' NOT NULL,
	`domain_ids_json` text DEFAULT '[]' NOT NULL,
	`density` text DEFAULT 'auto' NOT NULL,
	`is_grid_visible` integer DEFAULT true NOT NULL,
	`is_snap_to_grid` integer DEFAULT true NOT NULL,
	`viewport_x` real DEFAULT 0 NOT NULL,
	`viewport_y` real DEFAULT 0 NOT NULL,
	`viewport_zoom` real DEFAULT 0.9 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `erd_diagrams_project_idx` ON `erd_diagrams` (`project_id`);--> statement-breakpoint
CREATE TABLE `erd_domains` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`color_token` text DEFAULT 'blue' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `erd_domains_project_name_uq` ON `erd_domains` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `erd_enums` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`namespace_id` text NOT NULL,
	`name` text NOT NULL,
	`values_json` text DEFAULT '[]' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`namespace_id`) REFERENCES `erd_namespaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `erd_enums_project_ns_name_uq` ON `erd_enums` (`project_id`,`namespace_id`,`name`);--> statement-breakpoint
CREATE TABLE `erd_indexes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`table_id` text NOT NULL,
	`name` text NOT NULL,
	`column_ids_json` text DEFAULT '[]' NOT NULL,
	`is_unique` integer DEFAULT false NOT NULL,
	`method` text DEFAULT 'btree' NOT NULL,
	`where_clause` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`table_id`) REFERENCES `erd_tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `erd_indexes_table_idx` ON `erd_indexes` (`table_id`);--> statement-breakpoint
CREATE TABLE `erd_namespaces` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `erd_namespaces_project_name_uq` ON `erd_namespaces` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `erd_projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`workspace_path` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `erd_projects_updated_idx` ON `erd_projects` ("updated_at" desc);--> statement-breakpoint
CREATE TABLE `erd_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`conversation_id` text,
	`session_id` text,
	`title` text NOT NULL,
	`rationale` text DEFAULT '' NOT NULL,
	`base_revision` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`operations_json` text NOT NULL,
	`validation_json` text NOT NULL,
	`blast_radius_json` text NOT NULL,
	`applied_revision` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`conversation_id`) REFERENCES `erd_conversations`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `erd_proposals_project_status_idx` ON `erd_proposals` (`project_id`,`status`,"created_at" desc);--> statement-breakpoint
CREATE TABLE `erd_relationships` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`source_table_id` text NOT NULL,
	`source_column_ids_json` text DEFAULT '[]' NOT NULL,
	`target_table_id` text NOT NULL,
	`target_column_ids_json` text DEFAULT '[]' NOT NULL,
	`cardinality` text DEFAULT '1:N' NOT NULL,
	`is_identifying` integer DEFAULT false NOT NULL,
	`on_delete` text DEFAULT 'NO ACTION' NOT NULL,
	`on_update` text DEFAULT 'NO ACTION' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_table_id`) REFERENCES `erd_tables`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_table_id`) REFERENCES `erd_tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `erd_relationships_project_source_idx` ON `erd_relationships` (`project_id`,`source_table_id`);--> statement-breakpoint
CREATE INDEX `erd_relationships_project_target_idx` ON `erd_relationships` (`project_id`,`target_table_id`);--> statement-breakpoint
CREATE TABLE `erd_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`revision` integer NOT NULL,
	`label` text NOT NULL,
	`author` text DEFAULT 'user' NOT NULL,
	`schema_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `erd_snapshots_project_created_idx` ON `erd_snapshots` (`project_id`,"created_at" desc);--> statement-breakpoint
CREATE TABLE `erd_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`namespace_id` text NOT NULL,
	`domain_id` text,
	`name` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`namespace_id`) REFERENCES `erd_namespaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`domain_id`) REFERENCES `erd_domains`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `erd_tables_project_ns_name_uq` ON `erd_tables` (`project_id`,`namespace_id`,`name`);--> statement-breakpoint
CREATE INDEX `erd_tables_project_domain_idx` ON `erd_tables` (`project_id`,`domain_id`);--> statement-breakpoint
CREATE INDEX `erd_tables_project_name_idx` ON `erd_tables` (`project_id`,`name`);
CREATE TABLE `sd_adr_elements` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`adr_id` text NOT NULL,
	`element_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`adr_id`) REFERENCES `sd_adrs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_adr_elements_uq` ON `sd_adr_elements` (`adr_id`,`element_id`);--> statement-breakpoint
CREATE INDEX `sd_adr_elements_element_idx` ON `sd_adr_elements` (`element_id`);--> statement-breakpoint
CREATE TABLE `sd_adrs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`adr_number` integer NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`context` text DEFAULT '' NOT NULL,
	`decision` text DEFAULT '' NOT NULL,
	`consequences` text DEFAULT '' NOT NULL,
	`superseded_by_adr_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`superseded_by_adr_id`) REFERENCES `sd_adrs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_adrs_project_number_uq` ON `sd_adrs` (`project_id`,`adr_number`);--> statement-breakpoint
CREATE INDEX `sd_adrs_project_idx` ON `sd_adrs` (`project_id`);--> statement-breakpoint
CREATE TABLE `sd_bounded_contexts` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`owner` text DEFAULT '' NOT NULL,
	`color_token` text DEFAULT 'blue' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_bounded_contexts_project_key_uq` ON `sd_bounded_contexts` (`project_id`,`key`);--> statement-breakpoint
CREATE UNIQUE INDEX `sd_bounded_contexts_project_name_uq` ON `sd_bounded_contexts` (`project_id`,`name`);--> statement-breakpoint
CREATE INDEX `sd_bounded_contexts_project_idx` ON `sd_bounded_contexts` (`project_id`);--> statement-breakpoint
CREATE TABLE `sd_capacity_estimates` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`dau` integer DEFAULT 0 NOT NULL,
	`requests_per_user_per_day` real DEFAULT 1 NOT NULL,
	`read_write_ratio` text DEFAULT '10:1' NOT NULL,
	`peak_multiplier` real DEFAULT 3 NOT NULL,
	`avg_request_kb` real DEFAULT 2 NOT NULL,
	`avg_response_kb` real DEFAULT 10 NOT NULL,
	`avg_record_kb` real DEFAULT 4 NOT NULL,
	`retention_years` real DEFAULT 5 NOT NULL,
	`cache_hot_ratio` real DEFAULT 0.2 NOT NULL,
	`computed_avg_rps` real DEFAULT 0 NOT NULL,
	`computed_peak_rps` real DEFAULT 0 NOT NULL,
	`computed_ingress_mbps` real DEFAULT 0 NOT NULL,
	`computed_egress_mbps` real DEFAULT 0 NOT NULL,
	`computed_daily_storage_gb` real DEFAULT 0 NOT NULL,
	`computed_total_storage_gb` real DEFAULT 0 NOT NULL,
	`computed_cache_gb` real DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_capacity_estimates_project_key_uq` ON `sd_capacity_estimates` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `sd_capacity_estimates_project_idx` ON `sd_capacity_estimates` (`project_id`);--> statement-breakpoint
CREATE TABLE `sd_conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`gateway_session_id` text,
	`harness_session_id` text,
	`agent_id` text,
	`agent_label` text,
	`title` text DEFAULT 'New Chat' NOT NULL,
	`default_scope` text DEFAULT 'active_view' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`last_activity_at` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sd_conversations_project_activity_idx` ON `sd_conversations` (`project_id`,`is_archived`,"last_activity_at" desc);--> statement-breakpoint
CREATE UNIQUE INDEX `sd_conversations_gateway_session_uq` ON `sd_conversations` (`gateway_session_id`);--> statement-breakpoint
CREATE INDEX `sd_conversations_harness_session_idx` ON `sd_conversations` (`project_id`,`harness_session_id`);--> statement-breakpoint
CREATE TABLE `sd_deployment_nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`parent_node_id` text,
	`name` text NOT NULL,
	`node_kind` text DEFAULT 'cluster' NOT NULL,
	`environment` text DEFAULT 'production' NOT NULL,
	`technology` text DEFAULT '' NOT NULL,
	`trust_boundary_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_node_id`) REFERENCES `sd_deployment_nodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`trust_boundary_id`) REFERENCES `sd_trust_boundaries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_deployment_nodes_project_key_uq` ON `sd_deployment_nodes` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `sd_deployment_nodes_project_parent_idx` ON `sd_deployment_nodes` (`project_id`,`parent_node_id`);--> statement-breakpoint
CREATE TABLE `sd_deployment_placements` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`deployment_node_id` text NOT NULL,
	`element_id` text NOT NULL,
	`replicas` integer DEFAULT 1 NOT NULL,
	`scaling_mode` text DEFAULT 'fixed' NOT NULL,
	`redundancy_note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`deployment_node_id`) REFERENCES `sd_deployment_nodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_deployment_placements_node_element_uq` ON `sd_deployment_placements` (`deployment_node_id`,`element_id`);--> statement-breakpoint
CREATE INDEX `sd_deployment_placements_project_element_idx` ON `sd_deployment_placements` (`project_id`,`element_id`);--> statement-breakpoint
CREATE TABLE `sd_elements` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`subtype` text DEFAULT 'service' NOT NULL,
	`parent_element_id` text,
	`bounded_context_id` text,
	`trust_boundary_id` text,
	`technology` text DEFAULT '' NOT NULL,
	`responsibility` text DEFAULT '' NOT NULL,
	`owner` text DEFAULT '' NOT NULL,
	`criticality` text DEFAULT 'medium' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`bounded_context_id`) REFERENCES `sd_bounded_contexts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`trust_boundary_id`) REFERENCES `sd_trust_boundaries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_elements_project_key_uq` ON `sd_elements` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `sd_elements_project_kind_idx` ON `sd_elements` (`project_id`,`kind`);--> statement-breakpoint
CREATE INDEX `sd_elements_project_parent_idx` ON `sd_elements` (`project_id`,`parent_element_id`);--> statement-breakpoint
CREATE INDEX `sd_elements_project_bc_idx` ON `sd_elements` (`project_id`,`bounded_context_id`);--> statement-breakpoint
CREATE INDEX `sd_elements_project_name_idx` ON `sd_elements` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `sd_nfr_elements` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`nfr_id` text NOT NULL,
	`element_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`nfr_id`) REFERENCES `sd_nfrs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_nfr_elements_uq` ON `sd_nfr_elements` (`nfr_id`,`element_id`);--> statement-breakpoint
CREATE INDEX `sd_nfr_elements_element_idx` ON `sd_nfr_elements` (`element_id`);--> statement-breakpoint
CREATE TABLE `sd_nfrs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`target_metric` text NOT NULL,
	`priority` text DEFAULT 'must' NOT NULL,
	`rationale` text DEFAULT '' NOT NULL,
	`verification_approach` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_nfrs_project_key_uq` ON `sd_nfrs` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `sd_nfrs_project_idx` ON `sd_nfrs` (`project_id`);--> statement-breakpoint
CREATE TABLE `sd_projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`workspace_path` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sd_projects_updated_idx` ON `sd_projects` ("updated_at" desc);--> statement-breakpoint
CREATE TABLE `sd_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`conversation_id` text,
	`session_id` text,
	`title` text NOT NULL,
	`rationale` text DEFAULT '' NOT NULL,
	`source` text DEFAULT 'mcp_agent' NOT NULL,
	`base_revision` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`operations_json` text NOT NULL,
	`validation_json` text NOT NULL,
	`blast_radius_json` text NOT NULL,
	`applied_revision` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`conversation_id`) REFERENCES `sd_conversations`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sd_proposals_project_status_idx` ON `sd_proposals` (`project_id`,`status`,"created_at" desc);--> statement-breakpoint
CREATE TABLE `sd_relationships` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`source_element_id` text NOT NULL,
	`target_element_id` text NOT NULL,
	`label` text NOT NULL,
	`communication_mode` text DEFAULT 'sync' NOT NULL,
	`protocol` text DEFAULT '' NOT NULL,
	`auth_mechanism` text DEFAULT '' NOT NULL,
	`encryption_note` text DEFAULT '' NOT NULL,
	`data_classification` text DEFAULT 'internal' NOT NULL,
	`latency_budget_ms` integer,
	`throughput_note` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_relationships_project_key_uq` ON `sd_relationships` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `sd_relationships_project_source_idx` ON `sd_relationships` (`project_id`,`source_element_id`);--> statement-breakpoint
CREATE INDEX `sd_relationships_project_target_idx` ON `sd_relationships` (`project_id`,`target_element_id`);--> statement-breakpoint
CREATE TABLE `sd_runtime_flow_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`flow_id` text NOT NULL,
	`step_order` integer NOT NULL,
	`step_label` text DEFAULT '' NOT NULL,
	`step_type` text DEFAULT 'sequential' NOT NULL,
	`source_element_id` text NOT NULL,
	`target_element_id` text NOT NULL,
	`relationship_id` text,
	`description` text NOT NULL,
	`condition_label` text DEFAULT '' NOT NULL,
	`payload_summary` text DEFAULT '' NOT NULL,
	`failure_mode_note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`flow_id`) REFERENCES `sd_runtime_flows`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`relationship_id`) REFERENCES `sd_relationships`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sd_runtime_flow_steps_flow_order_idx` ON `sd_runtime_flow_steps` (`flow_id`,`step_order`);--> statement-breakpoint
CREATE INDEX `sd_runtime_flow_steps_project_idx` ON `sd_runtime_flow_steps` (`project_id`);--> statement-breakpoint
CREATE TABLE `sd_runtime_flows` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`bounded_context_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bounded_context_id`) REFERENCES `sd_bounded_contexts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_runtime_flows_project_key_uq` ON `sd_runtime_flows` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `sd_runtime_flows_project_idx` ON `sd_runtime_flows` (`project_id`);--> statement-breakpoint
CREATE TABLE `sd_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`revision` integer NOT NULL,
	`label` text NOT NULL,
	`author` text DEFAULT 'user' NOT NULL,
	`document_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sd_snapshots_project_created_idx` ON `sd_snapshots` (`project_id`,"created_at" desc);--> statement-breakpoint
CREATE TABLE `sd_trust_boundaries` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`security_tier` text DEFAULT 'internal' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`color_token` text DEFAULT 'amber' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_trust_boundaries_project_key_uq` ON `sd_trust_boundaries` (`project_id`,`key`);--> statement-breakpoint
CREATE UNIQUE INDEX `sd_trust_boundaries_project_name_uq` ON `sd_trust_boundaries` (`project_id`,`name`);--> statement-breakpoint
CREATE INDEX `sd_trust_boundaries_project_idx` ON `sd_trust_boundaries` (`project_id`);--> statement-breakpoint
CREATE TABLE `sd_view_frames` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`view_id` text NOT NULL,
	`frame_kind` text DEFAULT 'bounded_context' NOT NULL,
	`bounded_context_id` text,
	`trust_boundary_id` text,
	`label` text NOT NULL,
	`color_token` text DEFAULT 'blue' NOT NULL,
	`x` real DEFAULT 0 NOT NULL,
	`y` real DEFAULT 0 NOT NULL,
	`width` real DEFAULT 360 NOT NULL,
	`height` real DEFAULT 260 NOT NULL,
	`is_collapsed` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`view_id`) REFERENCES `sd_views`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bounded_context_id`) REFERENCES `sd_bounded_contexts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`trust_boundary_id`) REFERENCES `sd_trust_boundaries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sd_view_frames_view_idx` ON `sd_view_frames` (`view_id`);--> statement-breakpoint
CREATE TABLE `sd_view_nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`view_id` text NOT NULL,
	`target_kind` text DEFAULT 'element' NOT NULL,
	`element_id` text,
	`deployment_node_id` text,
	`x` real DEFAULT 0 NOT NULL,
	`y` real DEFAULT 0 NOT NULL,
	`width` real,
	`height` real,
	`is_collapsed` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`view_id`) REFERENCES `sd_views`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`deployment_node_id`) REFERENCES `sd_deployment_nodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sd_view_nodes_view_idx` ON `sd_view_nodes` (`view_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sd_view_nodes_view_element_uq` ON `sd_view_nodes` (`view_id`,`element_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sd_view_nodes_view_deployment_uq` ON `sd_view_nodes` (`view_id`,`deployment_node_id`);--> statement-breakpoint
CREATE TABLE `sd_view_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`view_id` text NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`color_token` text DEFAULT 'amber' NOT NULL,
	`x` real DEFAULT 0 NOT NULL,
	`y` real DEFAULT 0 NOT NULL,
	`width` real DEFAULT 220 NOT NULL,
	`height` real DEFAULT 110 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`view_id`) REFERENCES `sd_views`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sd_view_notes_view_idx` ON `sd_view_notes` (`view_id`);--> statement-breakpoint
CREATE TABLE `sd_views` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`view_type` text DEFAULT 'container' NOT NULL,
	`scope_element_id` text,
	`bounded_context_id` text,
	`flow_id` text,
	`density` text DEFAULT 'auto' NOT NULL,
	`active_perspective` text DEFAULT 'none' NOT NULL,
	`is_grid_visible` integer DEFAULT true NOT NULL,
	`is_snap_to_grid` integer DEFAULT true NOT NULL,
	`viewport_x` real DEFAULT 0 NOT NULL,
	`viewport_y` real DEFAULT 0 NOT NULL,
	`viewport_zoom` real DEFAULT 0.9 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scope_element_id`) REFERENCES `sd_elements`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`bounded_context_id`) REFERENCES `sd_bounded_contexts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`flow_id`) REFERENCES `sd_runtime_flows`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_views_project_key_uq` ON `sd_views` (`project_id`,`key`);--> statement-breakpoint
CREATE INDEX `sd_views_project_idx` ON `sd_views` (`project_id`);
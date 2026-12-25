ALTER TABLE `sd_projects` ADD `profiles_json` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `sd_elements` ADD `custom_stereotype` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `sd_capacity_estimates` ADD `workload_model` text DEFAULT 'user_traffic' NOT NULL;
--> statement-breakpoint
ALTER TABLE `sd_capacity_estimates` ADD `inputs_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE `sd_capacity_estimates` ADD `computed_metrics_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
CREATE TABLE `sd_diagnostic_waivers` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`code` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`rationale` text NOT NULL,
	`adr_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `sd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`adr_id`) REFERENCES `sd_adrs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sd_diagnostic_waivers_uq` ON `sd_diagnostic_waivers` (`project_id`,`code`,`entity_type`,`entity_id`);
--> statement-breakpoint
CREATE INDEX `sd_diagnostic_waivers_project_idx` ON `sd_diagnostic_waivers` (`project_id`);

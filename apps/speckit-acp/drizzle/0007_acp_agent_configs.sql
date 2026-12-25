CREATE TABLE IF NOT EXISTS `acp_agent_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`registry_agent_id` text,
	`label` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`icon_url` text,
	`command` text NOT NULL,
	`args_json` text DEFAULT '[]' NOT NULL,
	`env_json` text,
	`enabled` integer DEFAULT 1 NOT NULL,
	`supports_steering` integer,
	`distribution` text,
	`installed_version` text,
	`managed_install_path` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `acp_agent_configs_registry_id_idx` ON `acp_agent_configs` (`registry_agent_id`);

CREATE TABLE `harness_usage_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`fetched_at` text,
	`retry_after_until` text,
	`snapshot_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);

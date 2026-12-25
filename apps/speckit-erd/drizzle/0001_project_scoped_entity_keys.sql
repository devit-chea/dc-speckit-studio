PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_erd_columns` (
	`id` text NOT NULL,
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
	PRIMARY KEY(`project_id`, `id`),
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`table_id`) REFERENCES `erd_tables`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_erd_columns`("id", "project_id", "table_id", "name", "data_type", "length", "precision", "scale", "is_primary_key", "pk_order", "is_nullable", "is_unique", "is_auto_increment", "default_value", "note", "sort_order", "created_at", "updated_at") SELECT "id", "project_id", "table_id", "name", "data_type", "length", "precision", "scale", "is_primary_key", "pk_order", "is_nullable", "is_unique", "is_auto_increment", "default_value", "note", "sort_order", "created_at", "updated_at" FROM `erd_columns`;--> statement-breakpoint
DROP TABLE `erd_columns`;--> statement-breakpoint
ALTER TABLE `__new_erd_columns` RENAME TO `erd_columns`;--> statement-breakpoint
CREATE INDEX `erd_columns_table_order_idx` ON `erd_columns` (`project_id`,`table_id`,`sort_order`);--> statement-breakpoint
CREATE UNIQUE INDEX `erd_columns_table_name_uq` ON `erd_columns` (`project_id`,`table_id`,`name`);--> statement-breakpoint
CREATE INDEX `erd_columns_project_name_idx` ON `erd_columns` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `__new_erd_constraints` (
	`id` text NOT NULL,
	`project_id` text NOT NULL,
	`table_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'check' NOT NULL,
	`expression` text DEFAULT '' NOT NULL,
	`column_ids_json` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `id`),
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`table_id`) REFERENCES `erd_tables`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_erd_constraints`("id", "project_id", "table_id", "name", "kind", "expression", "column_ids_json", "created_at", "updated_at") SELECT "id", "project_id", "table_id", "name", "kind", "expression", "column_ids_json", "created_at", "updated_at" FROM `erd_constraints`;--> statement-breakpoint
DROP TABLE `erd_constraints`;--> statement-breakpoint
ALTER TABLE `__new_erd_constraints` RENAME TO `erd_constraints`;--> statement-breakpoint
CREATE INDEX `erd_constraints_table_idx` ON `erd_constraints` (`project_id`,`table_id`);--> statement-breakpoint
CREATE TABLE `__new_erd_diagram_frames` (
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
	FOREIGN KEY (`project_id`,`domain_id`) REFERENCES `erd_domains`(`project_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_erd_diagram_frames`("id", "diagram_id", "project_id", "domain_id", "label", "color_token", "x", "y", "width", "height", "collapsed", "created_at", "updated_at") SELECT "id", "diagram_id", "project_id", "domain_id", "label", "color_token", "x", "y", "width", "height", "collapsed", "created_at", "updated_at" FROM `erd_diagram_frames`;--> statement-breakpoint
DROP TABLE `erd_diagram_frames`;--> statement-breakpoint
ALTER TABLE `__new_erd_diagram_frames` RENAME TO `erd_diagram_frames`;--> statement-breakpoint
CREATE INDEX `erd_diagram_frames_diagram_idx` ON `erd_diagram_frames` (`diagram_id`);--> statement-breakpoint
CREATE TABLE `__new_erd_diagram_nodes` (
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
	FOREIGN KEY (`project_id`,`table_id`) REFERENCES `erd_tables`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_erd_diagram_nodes`("id", "diagram_id", "project_id", "table_id", "x", "y", "collapsed", "created_at", "updated_at") SELECT "id", "diagram_id", "project_id", "table_id", "x", "y", "collapsed", "created_at", "updated_at" FROM `erd_diagram_nodes`;--> statement-breakpoint
DROP TABLE `erd_diagram_nodes`;--> statement-breakpoint
ALTER TABLE `__new_erd_diagram_nodes` RENAME TO `erd_diagram_nodes`;--> statement-breakpoint
CREATE UNIQUE INDEX `erd_diagram_nodes_diagram_table_uq` ON `erd_diagram_nodes` (`diagram_id`,`table_id`);--> statement-breakpoint
CREATE TABLE `__new_erd_enums` (
	`id` text NOT NULL,
	`project_id` text NOT NULL,
	`namespace_id` text NOT NULL,
	`name` text NOT NULL,
	`values_json` text DEFAULT '[]' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `id`),
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`namespace_id`) REFERENCES `erd_namespaces`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_erd_enums`("id", "project_id", "namespace_id", "name", "values_json", "note", "created_at", "updated_at") SELECT "id", "project_id", "namespace_id", "name", "values_json", "note", "created_at", "updated_at" FROM `erd_enums`;--> statement-breakpoint
DROP TABLE `erd_enums`;--> statement-breakpoint
ALTER TABLE `__new_erd_enums` RENAME TO `erd_enums`;--> statement-breakpoint
CREATE UNIQUE INDEX `erd_enums_project_ns_name_uq` ON `erd_enums` (`project_id`,`namespace_id`,`name`);--> statement-breakpoint
CREATE TABLE `__new_erd_indexes` (
	`id` text NOT NULL,
	`project_id` text NOT NULL,
	`table_id` text NOT NULL,
	`name` text NOT NULL,
	`column_ids_json` text DEFAULT '[]' NOT NULL,
	`is_unique` integer DEFAULT false NOT NULL,
	`method` text DEFAULT 'btree' NOT NULL,
	`where_clause` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `id`),
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`table_id`) REFERENCES `erd_tables`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_erd_indexes`("id", "project_id", "table_id", "name", "column_ids_json", "is_unique", "method", "where_clause", "created_at", "updated_at") SELECT "id", "project_id", "table_id", "name", "column_ids_json", "is_unique", "method", "where_clause", "created_at", "updated_at" FROM `erd_indexes`;--> statement-breakpoint
DROP TABLE `erd_indexes`;--> statement-breakpoint
ALTER TABLE `__new_erd_indexes` RENAME TO `erd_indexes`;--> statement-breakpoint
CREATE INDEX `erd_indexes_table_idx` ON `erd_indexes` (`project_id`,`table_id`);--> statement-breakpoint
CREATE TABLE `__new_erd_relationships` (
	`id` text NOT NULL,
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
	PRIMARY KEY(`project_id`, `id`),
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`source_table_id`) REFERENCES `erd_tables`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`target_table_id`) REFERENCES `erd_tables`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_erd_relationships`("id", "project_id", "name", "source_table_id", "source_column_ids_json", "target_table_id", "target_column_ids_json", "cardinality", "is_identifying", "on_delete", "on_update", "note", "created_at", "updated_at") SELECT "id", "project_id", "name", "source_table_id", "source_column_ids_json", "target_table_id", "target_column_ids_json", "cardinality", "is_identifying", "on_delete", "on_update", "note", "created_at", "updated_at" FROM `erd_relationships`;--> statement-breakpoint
DROP TABLE `erd_relationships`;--> statement-breakpoint
ALTER TABLE `__new_erd_relationships` RENAME TO `erd_relationships`;--> statement-breakpoint
CREATE INDEX `erd_relationships_project_source_idx` ON `erd_relationships` (`project_id`,`source_table_id`);--> statement-breakpoint
CREATE INDEX `erd_relationships_project_target_idx` ON `erd_relationships` (`project_id`,`target_table_id`);--> statement-breakpoint
CREATE TABLE `__new_erd_tables` (
	`id` text NOT NULL,
	`project_id` text NOT NULL,
	`namespace_id` text NOT NULL,
	`domain_id` text,
	`name` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `id`),
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`namespace_id`) REFERENCES `erd_namespaces`(`project_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`,`domain_id`) REFERENCES `erd_domains`(`project_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_erd_tables`("id", "project_id", "namespace_id", "domain_id", "name", "note", "tags_json", "created_at", "updated_at") SELECT "id", "project_id", "namespace_id", "domain_id", "name", "note", "tags_json", "created_at", "updated_at" FROM `erd_tables`;--> statement-breakpoint
DROP TABLE `erd_tables`;--> statement-breakpoint
ALTER TABLE `__new_erd_tables` RENAME TO `erd_tables`;--> statement-breakpoint
CREATE UNIQUE INDEX `erd_tables_project_ns_name_uq` ON `erd_tables` (`project_id`,`namespace_id`,`name`);--> statement-breakpoint
CREATE INDEX `erd_tables_project_domain_idx` ON `erd_tables` (`project_id`,`domain_id`);--> statement-breakpoint
CREATE INDEX `erd_tables_project_name_idx` ON `erd_tables` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `__new_erd_domains` (
	`id` text NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`color_token` text DEFAULT 'blue' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `id`),
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_erd_domains`("id", "project_id", "name", "description", "color_token", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "color_token", "created_at", "updated_at" FROM `erd_domains`;--> statement-breakpoint
DROP TABLE `erd_domains`;--> statement-breakpoint
ALTER TABLE `__new_erd_domains` RENAME TO `erd_domains`;--> statement-breakpoint
CREATE UNIQUE INDEX `erd_domains_project_name_uq` ON `erd_domains` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `__new_erd_namespaces` (
	`id` text NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `id`),
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_erd_namespaces`("id", "project_id", "name", "description", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "created_at", "updated_at" FROM `erd_namespaces`;--> statement-breakpoint
DROP TABLE `erd_namespaces`;--> statement-breakpoint
ALTER TABLE `__new_erd_namespaces` RENAME TO `erd_namespaces`;--> statement-breakpoint
CREATE UNIQUE INDEX `erd_namespaces_project_name_uq` ON `erd_namespaces` (`project_id`,`name`);--> statement-breakpoint
PRAGMA foreign_keys=ON;
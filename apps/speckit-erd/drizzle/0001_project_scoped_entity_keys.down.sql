-- Rollback for 0001_project_scoped_entity_keys.sql
-- Restores single-column global primary keys and single-column foreign keys (requires globally unique IDs across projects).
PRAGMA foreign_keys=OFF;
BEGIN;

CREATE TABLE `__old_erd_namespaces` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
INSERT INTO `__old_erd_namespaces`("id", "project_id", "name", "description", "created_at", "updated_at")
SELECT "id", "project_id", "name", "description", "created_at", "updated_at" FROM `erd_namespaces`;
DROP TABLE `erd_namespaces`;
ALTER TABLE `__old_erd_namespaces` RENAME TO `erd_namespaces`;
CREATE UNIQUE INDEX `erd_namespaces_project_name_uq` ON `erd_namespaces` (`project_id`,`name`);

CREATE TABLE `__old_erd_domains` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`color_token` text DEFAULT 'blue' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `erd_projects`(`id`) ON UPDATE no action ON DELETE cascade
);
INSERT INTO `__old_erd_domains`("id", "project_id", "name", "description", "color_token", "created_at", "updated_at")
SELECT "id", "project_id", "name", "description", "color_token", "created_at", "updated_at" FROM `erd_domains`;
DROP TABLE `erd_domains`;
ALTER TABLE `__old_erd_domains` RENAME TO `erd_domains`;
CREATE UNIQUE INDEX `erd_domains_project_name_uq` ON `erd_domains` (`project_id`,`name`);

CREATE TABLE `__old_erd_enums` (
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
INSERT INTO `__old_erd_enums`("id", "project_id", "namespace_id", "name", "values_json", "note", "created_at", "updated_at")
SELECT "id", "project_id", "namespace_id", "name", "values_json", "note", "created_at", "updated_at" FROM `erd_enums`;
DROP TABLE `erd_enums`;
ALTER TABLE `__old_erd_enums` RENAME TO `erd_enums`;
CREATE UNIQUE INDEX `erd_enums_project_ns_name_uq` ON `erd_enums` (`project_id`,`namespace_id`,`name`);

CREATE TABLE `__old_erd_tables` (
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
INSERT INTO `__old_erd_tables`("id", "project_id", "namespace_id", "domain_id", "name", "note", "tags_json", "created_at", "updated_at")
SELECT "id", "project_id", "namespace_id", "domain_id", "name", "note", "tags_json", "created_at", "updated_at" FROM `erd_tables`;
DROP TABLE `erd_tables`;
ALTER TABLE `__old_erd_tables` RENAME TO `erd_tables`;
CREATE UNIQUE INDEX `erd_tables_project_ns_name_uq` ON `erd_tables` (`project_id`,`namespace_id`,`name`);
CREATE INDEX `erd_tables_project_domain_idx` ON `erd_tables` (`project_id`,`domain_id`);
CREATE INDEX `erd_tables_project_name_idx` ON `erd_tables` (`project_id`,`name`);

CREATE TABLE `__old_erd_columns` (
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
INSERT INTO `__old_erd_columns`("id", "project_id", "table_id", "name", "data_type", "length", "precision", "scale", "is_primary_key", "pk_order", "is_nullable", "is_unique", "is_auto_increment", "default_value", "note", "sort_order", "created_at", "updated_at")
SELECT "id", "project_id", "table_id", "name", "data_type", "length", "precision", "scale", "is_primary_key", "pk_order", "is_nullable", "is_unique", "is_auto_increment", "default_value", "note", "sort_order", "created_at", "updated_at" FROM `erd_columns`;
DROP TABLE `erd_columns`;
ALTER TABLE `__old_erd_columns` RENAME TO `erd_columns`;
CREATE INDEX `erd_columns_table_order_idx` ON `erd_columns` (`table_id`,`sort_order`);
CREATE UNIQUE INDEX `erd_columns_table_name_uq` ON `erd_columns` (`table_id`,`name`);
CREATE INDEX `erd_columns_project_name_idx` ON `erd_columns` (`project_id`,`name`);

CREATE TABLE `__old_erd_indexes` (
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
INSERT INTO `__old_erd_indexes`("id", "project_id", "table_id", "name", "column_ids_json", "is_unique", "method", "where_clause", "created_at", "updated_at")
SELECT "id", "project_id", "table_id", "name", "column_ids_json", "is_unique", "method", "where_clause", "created_at", "updated_at" FROM `erd_indexes`;
DROP TABLE `erd_indexes`;
ALTER TABLE `__old_erd_indexes` RENAME TO `erd_indexes`;
CREATE INDEX `erd_indexes_table_idx` ON `erd_indexes` (`table_id`);

CREATE TABLE `__old_erd_constraints` (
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
INSERT INTO `__old_erd_constraints`("id", "project_id", "table_id", "name", "kind", "expression", "column_ids_json", "created_at", "updated_at")
SELECT "id", "project_id", "table_id", "name", "kind", "expression", "column_ids_json", "created_at", "updated_at" FROM `erd_constraints`;
DROP TABLE `erd_constraints`;
ALTER TABLE `__old_erd_constraints` RENAME TO `erd_constraints`;
CREATE INDEX `erd_constraints_table_idx` ON `erd_constraints` (`table_id`);

CREATE TABLE `__old_erd_relationships` (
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
INSERT INTO `__old_erd_relationships`("id", "project_id", "name", "source_table_id", "source_column_ids_json", "target_table_id", "target_column_ids_json", "cardinality", "is_identifying", "on_delete", "on_update", "note", "created_at", "updated_at")
SELECT "id", "project_id", "name", "source_table_id", "source_column_ids_json", "target_table_id", "target_column_ids_json", "cardinality", "is_identifying", "on_delete", "on_update", "note", "created_at", "updated_at" FROM `erd_relationships`;
DROP TABLE `erd_relationships`;
ALTER TABLE `__old_erd_relationships` RENAME TO `erd_relationships`;
CREATE INDEX `erd_relationships_project_source_idx` ON `erd_relationships` (`project_id`,`source_table_id`);
CREATE INDEX `erd_relationships_project_target_idx` ON `erd_relationships` (`project_id`,`target_table_id`);

CREATE TABLE `__old_erd_diagram_nodes` (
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
INSERT INTO `__old_erd_diagram_nodes`("id", "diagram_id", "project_id", "table_id", "x", "y", "collapsed", "created_at", "updated_at")
SELECT "id", "diagram_id", "project_id", "table_id", "x", "y", "collapsed", "created_at", "updated_at" FROM `erd_diagram_nodes`;
DROP TABLE `erd_diagram_nodes`;
ALTER TABLE `__old_erd_diagram_nodes` RENAME TO `erd_diagram_nodes`;
CREATE UNIQUE INDEX `erd_diagram_nodes_diagram_table_uq` ON `erd_diagram_nodes` (`diagram_id`,`table_id`);

CREATE TABLE `__old_erd_diagram_frames` (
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
INSERT INTO `__old_erd_diagram_frames`("id", "diagram_id", "project_id", "domain_id", "label", "color_token", "x", "y", "width", "height", "collapsed", "created_at", "updated_at")
SELECT "id", "diagram_id", "project_id", "domain_id", "label", "color_token", "x", "y", "width", "height", "collapsed", "created_at", "updated_at" FROM `erd_diagram_frames`;
DROP TABLE `erd_diagram_frames`;
ALTER TABLE `__old_erd_diagram_frames` RENAME TO `erd_diagram_frames`;
CREATE INDEX `erd_diagram_frames_diagram_idx` ON `erd_diagram_frames` (`diagram_id`);

COMMIT;
PRAGMA foreign_keys=ON;

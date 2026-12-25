-- Rollback for 0000_erd_initial.sql (drops tables in reverse foreign-key dependency order)
DROP TABLE IF EXISTS `erd_proposals`;
DROP TABLE IF EXISTS `erd_conversations`;
DROP TABLE IF EXISTS `erd_snapshots`;
DROP TABLE IF EXISTS `erd_diagram_notes`;
DROP TABLE IF EXISTS `erd_diagram_frames`;
DROP TABLE IF EXISTS `erd_diagram_nodes`;
DROP TABLE IF EXISTS `erd_diagrams`;
DROP TABLE IF EXISTS `erd_relationships`;
DROP TABLE IF EXISTS `erd_constraints`;
DROP TABLE IF EXISTS `erd_indexes`;
DROP TABLE IF EXISTS `erd_columns`;
DROP TABLE IF EXISTS `erd_tables`;
DROP TABLE IF EXISTS `erd_enums`;
DROP TABLE IF EXISTS `erd_domains`;
DROP TABLE IF EXISTS `erd_namespaces`;
DROP TABLE IF EXISTS `erd_projects`;

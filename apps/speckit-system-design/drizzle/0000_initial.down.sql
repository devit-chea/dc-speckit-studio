-- Reversible rollback script for 0000_initial.sql
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS `sd_proposals`;
DROP TABLE IF EXISTS `sd_conversations`;
DROP TABLE IF EXISTS `sd_snapshots`;
DROP TABLE IF EXISTS `sd_adr_elements`;
DROP TABLE IF EXISTS `sd_adrs`;
DROP TABLE IF EXISTS `sd_capacity_estimates`;
DROP TABLE IF EXISTS `sd_nfr_elements`;
DROP TABLE IF EXISTS `sd_nfrs`;
DROP TABLE IF EXISTS `sd_view_notes`;
DROP TABLE IF EXISTS `sd_view_frames`;
DROP TABLE IF EXISTS `sd_view_nodes`;
DROP TABLE IF EXISTS `sd_views`;
DROP TABLE IF EXISTS `sd_runtime_flow_steps`;
DROP TABLE IF EXISTS `sd_runtime_flows`;
DROP TABLE IF EXISTS `sd_deployment_placements`;
DROP TABLE IF EXISTS `sd_deployment_nodes`;
DROP TABLE IF EXISTS `sd_relationships`;
DROP TABLE IF EXISTS `sd_elements`;
DROP TABLE IF EXISTS `sd_trust_boundaries`;
DROP TABLE IF EXISTS `sd_bounded_contexts`;
DROP TABLE IF EXISTS `sd_projects`;

PRAGMA foreign_keys = ON;

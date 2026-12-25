-- Reversible rollback script for 0001_universal_system_design.sql
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS `sd_diagnostic_waivers`;
ALTER TABLE `sd_capacity_estimates` DROP COLUMN `computed_metrics_json`;
ALTER TABLE `sd_capacity_estimates` DROP COLUMN `inputs_json`;
ALTER TABLE `sd_capacity_estimates` DROP COLUMN `workload_model`;
ALTER TABLE `sd_elements` DROP COLUMN `custom_stereotype`;
ALTER TABLE `sd_projects` DROP COLUMN `profiles_json`;

PRAGMA foreign_keys = ON;

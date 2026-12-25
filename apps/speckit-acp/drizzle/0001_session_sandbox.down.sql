-- Reverses 0001_session_sandbox.sql. Never run automatically: a human runs it to roll back.
-- Requires SQLite >= 3.35 for ALTER TABLE ... DROP COLUMN.
DROP INDEX IF EXISTS `agent_sessions_sandbox_name_idx`;
ALTER TABLE `agent_sessions` DROP COLUMN `exported_at`;
ALTER TABLE `agent_sessions` DROP COLUMN `export_commit`;
ALTER TABLE `agent_sessions` DROP COLUMN `export_branch`;
ALTER TABLE `agent_sessions` DROP COLUMN `sandbox_policy`;
ALTER TABLE `agent_sessions` DROP COLUMN `sandbox_status`;
ALTER TABLE `agent_sessions` DROP COLUMN `sandbox_mode`;
ALTER TABLE `agent_sessions` DROP COLUMN `sandbox_name`;

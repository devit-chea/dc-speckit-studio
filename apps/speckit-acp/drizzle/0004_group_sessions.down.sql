-- Manual rollback for 0004_group_sessions.sql (requires SQLite >= 3.35.0)
ALTER TABLE `agent_sessions` DROP COLUMN `workspace_kind`;

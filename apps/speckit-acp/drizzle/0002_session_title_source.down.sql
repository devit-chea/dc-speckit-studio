-- Reverses 0002_session_title_source.sql. Never run automatically: a human runs it to roll back.
-- Requires SQLite >= 3.35 for ALTER TABLE ... DROP COLUMN.
ALTER TABLE `agent_sessions` DROP COLUMN `title_source`;

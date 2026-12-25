-- Reverses 0000_agent_sessions.sql. Never run automatically: a human runs it to roll the registry back.
-- Session history itself lives in each agent; dropping this table only loses Studio's links to it.
DROP INDEX IF EXISTS `agent_sessions_agent_conversation_uq`;
DROP INDEX IF EXISTS `agent_sessions_project_activity_idx`;
DROP TABLE IF EXISTS `agent_sessions`;

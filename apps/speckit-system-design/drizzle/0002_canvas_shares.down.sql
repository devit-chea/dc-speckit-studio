DROP INDEX IF EXISTS `sd_canvas_share_sessions_expires_idx`;
--> statement-breakpoint
DROP INDEX IF EXISTS `sd_canvas_share_sessions_share_idx`;
--> statement-breakpoint
DROP INDEX IF EXISTS `sd_canvas_share_sessions_token_hash_uq`;
--> statement-breakpoint
DROP TABLE IF EXISTS `sd_canvas_share_sessions`;
--> statement-breakpoint
DROP INDEX IF EXISTS `sd_canvas_shares_project_created_idx`;
--> statement-breakpoint
DROP INDEX IF EXISTS `sd_canvas_shares_token_hash_uq`;
--> statement-breakpoint
DROP TABLE IF EXISTS `sd_canvas_shares`;

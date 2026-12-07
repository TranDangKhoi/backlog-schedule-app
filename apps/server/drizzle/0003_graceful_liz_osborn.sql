CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`daily_budget` real NOT NULL,
	`week_starts_on` integer NOT NULL,
	`theme` text NOT NULL,
	`last_schedule_start` text,
	`steam_id` text DEFAULT '' NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `games` ADD `release_date` text;
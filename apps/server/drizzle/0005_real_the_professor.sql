ALTER TABLE `games` ADD `owned` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Games you have played (or are playing) must be yours. The rest start as "not bought".
UPDATE `games` SET `owned` = 1 WHERE `status` IN ('playing', 'paused', 'completed', 'dropped');

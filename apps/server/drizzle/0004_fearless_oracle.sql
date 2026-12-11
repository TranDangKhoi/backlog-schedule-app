ALTER TABLE `games` ADD `price` real;--> statement-breakpoint
ALTER TABLE `games` ADD `price_currency` text DEFAULT 'UAH' NOT NULL;--> statement-breakpoint
ALTER TABLE `games` ADD `sale_percent` integer DEFAULT 0 NOT NULL;
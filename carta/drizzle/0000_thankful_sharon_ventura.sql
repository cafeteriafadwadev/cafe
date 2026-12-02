CREATE TABLE `menu_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`subtitle` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`extra` text DEFAULT '' NOT NULL,
	`position` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `menu_items` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`price` integer NOT NULL,
	`category_id` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`variants` text DEFAULT '[]' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`position` integer DEFAULT 10000 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `menu_categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "title_required" CHECK(length(trim("menu_items"."title")) BETWEEN 1 AND 160),
	CONSTRAINT "price_valid" CHECK(typeof("menu_items"."price") = 'integer' AND "menu_items"."price" BETWEEN 0 AND 999999999),
	CONSTRAINT "active_valid" CHECK("menu_items"."active" IN (0, 1)),
	CONSTRAINT "variants_valid" CHECK(json_valid("menu_items"."variants"))
);
--> statement-breakpoint
CREATE TABLE `data_seeds` (
	`id` text PRIMARY KEY NOT NULL
);

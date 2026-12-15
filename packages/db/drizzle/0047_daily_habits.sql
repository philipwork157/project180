CREATE TABLE `habit_ticks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`habit_id` integer NOT NULL,
	`date` text NOT NULL,
	`activity_log_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`activity_log_id`) REFERENCES `activity_logs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `habit_ticks_habit_date_uq` ON `habit_ticks` (`habit_id`,`date`);--> statement-breakpoint
CREATE INDEX `habit_ticks_activity_log_idx` ON `habit_ticks` (`activity_log_id`);--> statement-breakpoint
CREATE TABLE `habits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`kind` text NOT NULL,
	`label` text,
	`activity_kind` text,
	`minutes` integer,
	`days` integer DEFAULT 127 NOT NULL,
	`created_by` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `habits_user_idx` ON `habits` (`user_id`);--> statement-breakpoint
CREATE INDEX `habits_created_by_idx` ON `habits` (`created_by`);--> statement-breakpoint
ALTER TABLE `users` ADD `step_goal` integer;
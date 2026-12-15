ALTER TABLE `step_logs` ADD `habit_fill` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `step_logs` ADD `steps_before` integer;--> statement-breakpoint
ALTER TABLE `water_logs` ADD `habit_fill` integer DEFAULT false NOT NULL;
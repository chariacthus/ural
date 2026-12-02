ALTER TABLE "people" ALTER COLUMN "sound_on" SET DEFAULT false;--> statement-breakpoint
-- The intro's sound is off unless a person turns it on: also for people who were there before.
UPDATE "people" SET "sound_on" = false;

-- One key for everyone (the owner's choice, 2 December 2026): nobody is an admin any more.
UPDATE "people" SET "is_admin" = false;--> statement-breakpoint
-- Start with a clean slate of wrong-key records, so nobody stays locked out by the old rules.
DELETE FROM "entry_attempts";

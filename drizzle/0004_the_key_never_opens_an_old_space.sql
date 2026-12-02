-- While migration 0002 ran, the version of the site that was still answering could turn
-- OWNER_KEY into one admin account once more. Undo that: nobody is an admin, and no
-- typed key opens an existing space. (The code no longer looks either up for the site's key.)
UPDATE "people" SET "is_admin" = false WHERE "is_admin";--> statement-breakpoint
UPDATE "people"
SET "key_hash" = 'shared:' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
WHERE "key_hash" NOT LIKE 'shared:%';

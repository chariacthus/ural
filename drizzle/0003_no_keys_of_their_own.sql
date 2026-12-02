-- One key for everyone: a key someone was given before no longer opens anything.
-- Their chats stay with the device that already holds its session cookie.
-- (A value that starts with "shared:" is no hash of any key, so nothing typed can match it.)
UPDATE "people"
SET "key_hash" = 'shared:' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

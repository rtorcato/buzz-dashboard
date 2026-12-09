-- Rollback for 0009_agents (#217, #219). Never run automatically.
--
-- 0009 is additive. Rolling back the app is usually enough: the tables can
-- stay, since nothing else reads them. Going back past both 0009 and 0008, run
-- this BEFORE 0008_communities_down.sql: that one only knows its 11 tables and
-- would leave agent rows behind under deleted community ids.
--
-- This drops every agent record, link and avatar; avatars live only here, so
-- back up first:
--
--   pg_dump "$DATABASE_URL" -t agents -t agent_avatars -t agent_platform_links > agents-backup.sql
--   psql "$DATABASE_URL" -c "\copy (SELECT * FROM registry_revisions WHERE agent_id IS NOT NULL) TO 'agent-revisions.csv' CSV HEADER"
--
-- Find 0009's hash (the newest row) and put it in the last statement:
--
--   SELECT id, hash, created_at FROM drizzle.__drizzle_migrations
--   ORDER BY created_at DESC LIMIT 1;

BEGIN;
DELETE FROM registry_revisions WHERE agent_id IS NOT NULL;
DROP INDEX IF EXISTS registry_revisions_agent_rev_uq;
ALTER TABLE registry_revisions DROP CONSTRAINT registry_revisions_target_ck;
ALTER TABLE registry_revisions DROP COLUMN agent_id;
ALTER TABLE registry_revisions ADD CONSTRAINT registry_revisions_target_ck
  CHECK (project_id IS NOT NULL OR channel_id IS NOT NULL);
-- Links and agents before avatars: agents holds a composite FK to them.
DROP TABLE IF EXISTS agent_platform_links;
DROP TABLE IF EXISTS agents;
DROP TABLE IF EXISTS agent_avatars;
DELETE FROM drizzle.__drizzle_migrations WHERE hash = '<0009 hash>';
COMMIT;

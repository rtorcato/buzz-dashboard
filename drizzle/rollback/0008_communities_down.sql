-- Rollback for 0008_communities (#74). Never run automatically.
--
-- Rolling back the app alone does NOT work past 0008: the old code inserts
-- without `hive`, which is now NOT NULL with no default. Run this whenever the
-- app goes back past 0008. It keeps ONE community (the oldest live one) and
-- DELETES every other community's rows from all 11 tables, because the old
-- code has no notion of them and their GitHub rows would collide under the
-- old keys. Back up first:
--
--   pg_dump "$DATABASE_URL" -t communities -t events -t cost_points -t agent_events \
--     -t needs_you_log -t settings -t projects -t project_repos -t channel_assignments \
--     -t project_agents -t registry_revisions -t ingest_tokens > pre-0008-down.sql
--
-- Find 0008's hash (the newest row) and put it in the last statement:
--
--   SELECT id, hash, created_at FROM drizzle.__drizzle_migrations
--   ORDER BY created_at DESC LIMIT 1;

BEGIN;

CREATE TEMP TABLE keep ON COMMIT DROP AS
  SELECT id, relay_url FROM communities
  ORDER BY (retired_at IS NULL) DESC, created_at, id LIMIT 1;

DELETE FROM registry_revisions WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM project_agents WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM channel_assignments WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM project_repos WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM projects WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM ingest_tokens WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM needs_you_log WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM settings WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM agent_events WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM cost_points WHERE hive NOT IN (SELECT id FROM keep);
DELETE FROM events WHERE hive NOT IN (SELECT id FROM keep);

-- Drop the new keys, foreign keys and indexes.
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_hive_communities_id_fk;
ALTER TABLE cost_points DROP CONSTRAINT IF EXISTS cost_points_hive_communities_id_fk;
ALTER TABLE agent_events DROP CONSTRAINT IF EXISTS agent_events_hive_communities_id_fk;
ALTER TABLE needs_you_log DROP CONSTRAINT IF EXISTS needs_you_log_hive_communities_id_fk;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_hive_communities_id_fk;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_hive_communities_id_fk;
ALTER TABLE project_repos DROP CONSTRAINT IF EXISTS project_repos_hive_communities_id_fk;
ALTER TABLE channel_assignments DROP CONSTRAINT IF EXISTS channel_assignments_hive_communities_id_fk;
ALTER TABLE project_agents DROP CONSTRAINT IF EXISTS project_agents_hive_communities_id_fk;
ALTER TABLE registry_revisions DROP CONSTRAINT IF EXISTS registry_revisions_hive_communities_id_fk;
ALTER TABLE ingest_tokens DROP CONSTRAINT IF EXISTS ingest_tokens_hive_communities_id_fk;
ALTER TABLE events DROP CONSTRAINT events_hive_source_source_id_pk;
ALTER TABLE cost_points DROP CONSTRAINT cost_points_hive_agent_series_model_metric_type_at_pk;
ALTER TABLE agent_events DROP CONSTRAINT agent_events_hive_id_pk;
ALTER TABLE needs_you_log DROP CONSTRAINT needs_you_log_hive_key_appeared_at_pk;
ALTER TABLE settings DROP CONSTRAINT settings_hive_key_pk;
DROP INDEX IF EXISTS events_hive_at_idx, cost_points_hive_at_idx, agent_events_hive_at_idx,
  events_repo_at_idx, events_channel_at_idx, events_ingest_kind_at_idx,
  events_ingest_platform_at_idx, events_ingest_agent_at_idx,
  cost_points_channel_at_idx, needs_you_log_cleared_idx;

-- Restore the 0007 keys and indexes.
ALTER TABLE events ADD CONSTRAINT events_source_source_id_pk PRIMARY KEY (source, source_id);
ALTER TABLE cost_points ADD CONSTRAINT cost_points_agent_series_model_metric_type_at_pk PRIMARY KEY (agent, series, model, metric, type, at);
ALTER TABLE agent_events ADD CONSTRAINT agent_events_pkey PRIMARY KEY (id);
ALTER TABLE needs_you_log ADD CONSTRAINT needs_you_log_key_appeared_at_pk PRIMARY KEY (key, appeared_at);
ALTER TABLE settings ADD CONSTRAINT settings_pkey PRIMARY KEY (key);
CREATE INDEX cost_points_channel_at_idx ON cost_points USING btree (channel, at) WHERE channel IS NOT NULL;
CREATE INDEX events_repo_at_idx ON events USING btree (lower(repo), at DESC NULLS LAST) WHERE repo IS NOT NULL;
CREATE INDEX events_channel_at_idx ON events USING btree (channel, at DESC NULLS LAST) WHERE channel IS NOT NULL;
CREATE INDEX events_ingest_kind_at_idx ON events USING btree (kind, at DESC NULLS LAST) WHERE source = 'ingest';
CREATE INDEX events_ingest_platform_at_idx ON events USING btree (platform, at DESC NULLS LAST) WHERE source = 'ingest';
CREATE INDEX events_ingest_agent_at_idx ON events USING btree (platform, agent_id, at DESC NULLS LAST) WHERE source = 'ingest';
CREATE INDEX needs_you_log_cleared_idx ON needs_you_log USING btree (cleared_at);

-- Allow NULL again first: a kept community with no relay_url writes NULL.
ALTER TABLE events ALTER COLUMN hive DROP NOT NULL;
ALTER TABLE cost_points ALTER COLUMN hive DROP NOT NULL;
ALTER TABLE agent_events ALTER COLUMN hive DROP NOT NULL;
ALTER TABLE needs_you_log ALTER COLUMN hive DROP NOT NULL;
ALTER TABLE settings ALTER COLUMN hive DROP NOT NULL;

-- hive goes back to the kept community's relay URL (the old app stores URLs).
-- The five tables that allowed NULL go back to allowing it; a community with
-- no relay_url leaves NULL.
UPDATE events SET hive = (SELECT relay_url FROM keep);
UPDATE cost_points SET hive = (SELECT relay_url FROM keep);
UPDATE agent_events SET hive = (SELECT relay_url FROM keep);
UPDATE needs_you_log SET hive = (SELECT relay_url FROM keep);
UPDATE settings SET hive = (SELECT relay_url FROM keep);
UPDATE projects SET hive = (SELECT relay_url FROM keep);
UPDATE project_repos SET hive = (SELECT relay_url FROM keep);
UPDATE channel_assignments SET hive = (SELECT relay_url FROM keep);
UPDATE project_agents SET hive = (SELECT relay_url FROM keep);
UPDATE registry_revisions SET hive = (SELECT relay_url FROM keep);
UPDATE ingest_tokens SET hive = (SELECT relay_url FROM keep);

DROP TABLE communities;
DELETE FROM drizzle.__drizzle_migrations WHERE hash = '<0008 hash>';
COMMIT;
-- The old app's boot (hiveStatements) puts the relay URL default back.

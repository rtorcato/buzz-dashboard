CREATE TABLE "communities" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"relay_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "communities_id_ck" CHECK ("communities"."id" ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
	CONSTRAINT "communities_label_ck" CHECK (char_length("communities"."label") BETWEEN 1 AND 80),
	CONSTRAINT "communities_relay_ck" CHECK ("communities"."relay_url" IS NULL OR "communities"."relay_url" ~ '^wss?://')
);
--> statement-breakpoint
-- #74 backfill (Devastator's design). Maps every distinct relay URL in a hive
-- column to a community id: the first label of its host, suffixed -2, -3 when
-- two URLs share one. Static SQL, no app config.
CREATE TEMP TABLE "hive_map" AS
WITH urls AS (
    SELECT DISTINCT "hive" FROM (
    SELECT "hive" FROM "events"
    UNION SELECT "hive" FROM "cost_points"
    UNION SELECT "hive" FROM "agent_events"
    UNION SELECT "hive" FROM "needs_you_log"
    UNION SELECT "hive" FROM "settings"
    UNION SELECT "hive" FROM "projects"
    UNION SELECT "hive" FROM "project_repos"
    UNION SELECT "hive" FROM "channel_assignments"
    UNION SELECT "hive" FROM "project_agents"
    UNION SELECT "hive" FROM "registry_revisions"
    UNION SELECT "hive" FROM "ingest_tokens"
    ) u WHERE "hive" IS NOT NULL
), base AS (
  SELECT "hive" AS url,
         coalesce(nullif(trim(both '-' FROM regexp_replace(lower(substring("hive" FROM '^wss?://([^./:]+)')), '[^a-z0-9-]+', '-', 'g')), ''), 'default') AS b
  FROM urls WHERE "hive" ~ '^wss?://'
)
SELECT url, CASE WHEN n = 1 THEN b ELSE left(b, 60) || '-' || n END AS id
FROM (SELECT url, b, row_number() OVER (PARTITION BY b ORDER BY url) AS n FROM base) s;--> statement-breakpoint
INSERT INTO "communities" ("id", "label", "relay_url") SELECT id, id, url FROM "hive_map";--> statement-breakpoint
-- A hive value that is neither NULL nor a ws(s) URL is not expected: abort
-- rather than guess, and the transaction rolls back.
DO $$
DECLARE bad text;
BEGIN
  SELECT "hive" INTO bad FROM (
    SELECT "hive" FROM "events"
    UNION SELECT "hive" FROM "cost_points"
    UNION SELECT "hive" FROM "agent_events"
    UNION SELECT "hive" FROM "needs_you_log"
    UNION SELECT "hive" FROM "settings"
    UNION SELECT "hive" FROM "projects"
    UNION SELECT "hive" FROM "project_repos"
    UNION SELECT "hive" FROM "channel_assignments"
    UNION SELECT "hive" FROM "project_agents"
    UNION SELECT "hive" FROM "registry_revisions"
    UNION SELECT "hive" FROM "ingest_tokens"
  ) u WHERE "hive" IS NOT NULL AND "hive" !~ '^wss?://' LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION '0008_communities: unexpected hive value %', bad;
  END IF;
END $$;--> statement-breakpoint
-- Rows with no hive (written before a relay was set) go to the community with
-- the most events; with none, to a "default" community with no relay yet.
INSERT INTO "communities" ("id", "label", "relay_url")
SELECT 'default', 'default', NULL
WHERE (EXISTS (SELECT 1 FROM "events" WHERE "hive" IS NULL) OR EXISTS (SELECT 1 FROM "cost_points" WHERE "hive" IS NULL) OR EXISTS (SELECT 1 FROM "agent_events" WHERE "hive" IS NULL) OR EXISTS (SELECT 1 FROM "needs_you_log" WHERE "hive" IS NULL) OR EXISTS (SELECT 1 FROM "settings" WHERE "hive" IS NULL))
  AND NOT EXISTS (SELECT 1 FROM "communities");--> statement-breakpoint
UPDATE "events" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "cost_points" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "agent_events" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "needs_you_log" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "settings" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "projects" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "project_repos" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "channel_assignments" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "project_agents" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "registry_revisions" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "ingest_tokens" t SET "hive" = m.id FROM "hive_map" m WHERE t."hive" = m.url;--> statement-breakpoint
UPDATE "events" SET "hive" = coalesce(
  (SELECT "hive" FROM "events" WHERE "hive" IN (SELECT id FROM "communities") GROUP BY "hive" ORDER BY count(*) DESC, "hive" LIMIT 1),
  (SELECT id FROM "communities" ORDER BY created_at, id LIMIT 1)
) WHERE "hive" IS NULL;--> statement-breakpoint
UPDATE "cost_points" SET "hive" = coalesce(
  (SELECT "hive" FROM "events" WHERE "hive" IN (SELECT id FROM "communities") GROUP BY "hive" ORDER BY count(*) DESC, "hive" LIMIT 1),
  (SELECT id FROM "communities" ORDER BY created_at, id LIMIT 1)
) WHERE "hive" IS NULL;--> statement-breakpoint
UPDATE "agent_events" SET "hive" = coalesce(
  (SELECT "hive" FROM "events" WHERE "hive" IN (SELECT id FROM "communities") GROUP BY "hive" ORDER BY count(*) DESC, "hive" LIMIT 1),
  (SELECT id FROM "communities" ORDER BY created_at, id LIMIT 1)
) WHERE "hive" IS NULL;--> statement-breakpoint
UPDATE "needs_you_log" SET "hive" = coalesce(
  (SELECT "hive" FROM "events" WHERE "hive" IN (SELECT id FROM "communities") GROUP BY "hive" ORDER BY count(*) DESC, "hive" LIMIT 1),
  (SELECT id FROM "communities" ORDER BY created_at, id LIMIT 1)
) WHERE "hive" IS NULL;--> statement-breakpoint
UPDATE "settings" SET "hive" = coalesce(
  (SELECT "hive" FROM "events" WHERE "hive" IN (SELECT id FROM "communities") GROUP BY "hive" ORDER BY count(*) DESC, "hive" LIMIT 1),
  (SELECT id FROM "communities" ORDER BY created_at, id LIMIT 1)
) WHERE "hive" IS NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "cost_points" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "agent_events" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "needs_you_log" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "project_repos" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "channel_assignments" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "project_agents" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "registry_revisions" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ingest_tokens" ALTER COLUMN "hive" DROP DEFAULT;--> statement-breakpoint
DROP INDEX "cost_points_channel_at_idx";--> statement-breakpoint
DROP INDEX "events_repo_at_idx";--> statement-breakpoint
DROP INDEX "events_channel_at_idx";--> statement-breakpoint
DROP INDEX "events_ingest_kind_at_idx";--> statement-breakpoint
DROP INDEX "events_ingest_platform_at_idx";--> statement-breakpoint
DROP INDEX "events_ingest_agent_at_idx";--> statement-breakpoint
DROP INDEX "needs_you_log_cleared_idx";--> statement-breakpoint
ALTER TABLE "cost_points" DROP CONSTRAINT "cost_points_agent_series_model_metric_type_at_pk";--> statement-breakpoint
ALTER TABLE "events" DROP CONSTRAINT "events_source_source_id_pk";--> statement-breakpoint
ALTER TABLE "needs_you_log" DROP CONSTRAINT "needs_you_log_key_appeared_at_pk";--> statement-breakpoint
ALTER TABLE "agent_events" DROP CONSTRAINT "agent_events_pkey";--> statement-breakpoint
ALTER TABLE "agent_events" ALTER COLUMN "hive" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "cost_points" ALTER COLUMN "hive" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ALTER COLUMN "hive" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "needs_you_log" ALTER COLUMN "hive" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_pkey";--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "hive" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_events" ADD CONSTRAINT "agent_events_hive_id_pk" PRIMARY KEY("hive","id");--> statement-breakpoint
ALTER TABLE "cost_points" ADD CONSTRAINT "cost_points_hive_agent_series_model_metric_type_at_pk" PRIMARY KEY("hive","agent","series","model","metric","type","at");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_hive_source_source_id_pk" PRIMARY KEY("hive","source","source_id");--> statement-breakpoint
ALTER TABLE "needs_you_log" ADD CONSTRAINT "needs_you_log_hive_key_appeared_at_pk" PRIMARY KEY("hive","key","appeared_at");--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_hive_key_pk" PRIMARY KEY("hive","key");--> statement-breakpoint
ALTER TABLE "agent_events" ADD CONSTRAINT "agent_events_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_assignments" ADD CONSTRAINT "channel_assignments_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_points" ADD CONSTRAINT "cost_points_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingest_tokens" ADD CONSTRAINT "ingest_tokens_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "needs_you_log" ADD CONSTRAINT "needs_you_log_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_agents" ADD CONSTRAINT "project_agents_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_repos" ADD CONSTRAINT "project_repos_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registry_revisions" ADD CONSTRAINT "registry_revisions_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_events_hive_at_idx" ON "agent_events" USING btree ("hive","at");--> statement-breakpoint
CREATE INDEX "cost_points_hive_at_idx" ON "cost_points" USING btree ("hive","at");--> statement-breakpoint
CREATE INDEX "events_hive_at_idx" ON "events" USING btree ("hive","at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "cost_points_channel_at_idx" ON "cost_points" USING btree ("hive","channel","at") WHERE "cost_points"."channel" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "events_repo_at_idx" ON "events" USING btree ("hive",lower("repo"),"at" DESC NULLS LAST) WHERE "events"."repo" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "events_channel_at_idx" ON "events" USING btree ("hive","channel","at" DESC NULLS LAST) WHERE "events"."channel" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "events_ingest_kind_at_idx" ON "events" USING btree ("hive","kind","at" DESC NULLS LAST) WHERE "events"."source" = 'ingest';--> statement-breakpoint
CREATE INDEX "events_ingest_platform_at_idx" ON "events" USING btree ("hive","platform","at" DESC NULLS LAST) WHERE "events"."source" = 'ingest';--> statement-breakpoint
CREATE INDEX "events_ingest_agent_at_idx" ON "events" USING btree ("hive","platform","agent_id","at" DESC NULLS LAST) WHERE "events"."source" = 'ingest';--> statement-breakpoint
CREATE INDEX "needs_you_log_cleared_idx" ON "needs_you_log" USING btree ("hive","cleared_at");--> statement-breakpoint
DROP TABLE "hive_map";

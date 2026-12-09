CREATE TABLE "agent_avatars" (
	"hive" text NOT NULL,
	"sha256" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_avatars_hive_sha256_pk" PRIMARY KEY("hive","sha256"),
	CONSTRAINT "agent_avatars_sha256_ck" CHECK ("agent_avatars"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "agent_avatars_size_ck" CHECK ("agent_avatars"."byte_size" = octet_length("agent_avatars"."bytes") AND "agent_avatars"."byte_size" <= 1048576),
	CONSTRAINT "agent_avatars_dims_ck" CHECK ("agent_avatars"."width" = 512 AND "agent_avatars"."height" = 512)
);
--> statement-breakpoint
CREATE TABLE "agent_platform_links" (
	"hive" text NOT NULL,
	"agent_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"external_id" text NOT NULL,
	"linked_by" text NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone,
	"synced" jsonb,
	"synced_at" timestamp with time zone,
	CONSTRAINT "agent_platform_links_pk" PRIMARY KEY("hive","platform","external_id"),
	CONSTRAINT "agent_platform_links_platform_ck" CHECK ("agent_platform_links"."platform" ~ '^[a-z0-9][a-z0-9-]{0,31}$'),
	CONSTRAINT "agent_platform_links_external_id_ck" CHECK ("agent_platform_links"."external_id" ~ '^[[:graph:]]{1,128}$'),
	CONSTRAINT "agent_platform_links_buzz_ck" CHECK ("agent_platform_links"."platform" <> 'buzz' OR "agent_platform_links"."external_id" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "agent_platform_links_linked_by_ck" CHECK ("agent_platform_links"."linked_by" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hive" text NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"role" text,
	"about" text,
	"persona_line" text,
	"instructions" text,
	"default_model" text,
	"runtime" text,
	"home_channel_id" text,
	"project_id" uuid,
	"avatar_sha256" text,
	"revision" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agents_hive_id_uq" UNIQUE("hive","id"),
	CONSTRAINT "agents_slug_ck" CHECK ("agents"."slug" ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
	CONSTRAINT "agents_name_ck" CHECK (char_length("agents"."name") BETWEEN 1 AND 64),
	CONSTRAINT "agents_role_ck" CHECK ("agents"."role" IS NULL OR char_length("agents"."role") <= 120),
	CONSTRAINT "agents_about_ck" CHECK ("agents"."about" IS NULL OR char_length("agents"."about") <= 4000),
	CONSTRAINT "agents_persona_line_ck" CHECK ("agents"."persona_line" IS NULL OR char_length("agents"."persona_line") <= 200),
	CONSTRAINT "agents_instructions_ck" CHECK ("agents"."instructions" IS NULL OR char_length("agents"."instructions") <= 32000),
	CONSTRAINT "agents_default_model_ck" CHECK ("agents"."default_model" IS NULL OR char_length("agents"."default_model") <= 128),
	CONSTRAINT "agents_runtime_ck" CHECK ("agents"."runtime" IS NULL OR "agents"."runtime" ~ '^[a-z0-9][a-z0-9-]{0,31}$'),
	CONSTRAINT "agents_home_channel_ck" CHECK ("agents"."home_channel_id" IS NULL OR char_length("agents"."home_channel_id") <= 128),
	CONSTRAINT "agents_avatar_ck" CHECK ("agents"."avatar_sha256" IS NULL OR "agents"."avatar_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "registry_revisions" DROP CONSTRAINT "registry_revisions_target_ck";--> statement-breakpoint
ALTER TABLE "registry_revisions" ADD COLUMN "agent_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_avatars" ADD CONSTRAINT "agent_avatars_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_platform_links" ADD CONSTRAINT "agent_platform_links_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_platform_links" ADD CONSTRAINT "agent_platform_links_agent_fk" FOREIGN KEY ("hive","agent_id") REFERENCES "public"."agents"("hive","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_hive_communities_id_fk" FOREIGN KEY ("hive") REFERENCES "public"."communities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_avatar_fk" FOREIGN KEY ("hive","avatar_sha256") REFERENCES "public"."agent_avatars"("hive","sha256") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_platform_links_live_uq" ON "agent_platform_links" USING btree ("agent_id","platform") WHERE "agent_platform_links"."retired_at" IS NULL;--> statement-breakpoint
CREATE INDEX "agent_platform_links_agent_idx" ON "agent_platform_links" USING btree ("agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agents_hive_slug_uq" ON "agents" USING btree ("hive","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "agents_hive_live_name_uq" ON "agents" USING btree ("hive",lower("name")) WHERE "agents"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "agents_hive_live_idx" ON "agents" USING btree ("hive","name") WHERE "agents"."archived_at" IS NULL;--> statement-breakpoint
ALTER TABLE "registry_revisions" ADD CONSTRAINT "registry_revisions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "registry_revisions_agent_rev_uq" ON "registry_revisions" USING btree ("agent_id","revision") WHERE "registry_revisions"."agent_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "registry_revisions" ADD CONSTRAINT "registry_revisions_target_ck" CHECK (("registry_revisions"."agent_id" IS NULL AND ("registry_revisions"."project_id" IS NOT NULL OR "registry_revisions"."channel_id" IS NOT NULL)) OR ("registry_revisions"."agent_id" IS NOT NULL AND "registry_revisions"."project_id" IS NULL AND "registry_revisions"."channel_id" IS NULL));
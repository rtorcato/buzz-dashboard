import { sql } from 'drizzle-orm'
import {
	type AnyPgColumn,
	boolean,
	check,
	customType,
	doublePrecision,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
} from 'drizzle-orm/pg-core'

// The community a row belongs to (#74, to Devastator's schema on the issue): a
// slug from `communities`, NOT NULL, no default, and in every key. Every insert
// names it, so one community's rows can never land under another's.
const hive = () =>
	text('hive')
		.notNull()
		.references((): AnyPgColumn => communities.id, { onDelete: 'restrict' })

// The non-secret registry of communities (#74). Keys and owners stay in
// config.json; this table gives every `hive` value a foreign-key target.
// Retired, never deleted.
export const communities = pgTable(
	'communities',
	{
		id: text('id').primaryKey(),
		label: text('label').notNull(),
		/** Null only for a backfilled install that never had a relay. */
		relayUrl: text('relay_url'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
		retiredAt: timestamp('retired_at', { withTimezone: true }),
	},
	(t) => [
		check('communities_id_ck', sql`${t.id} ~ '^[a-z0-9][a-z0-9-]{0,62}$'`),
		check('communities_label_ck', sql`char_length(${t.label}) BETWEEN 1 AND 80`),
		check('communities_relay_ck', sql`${t.relayUrl} IS NULL OR ${t.relayUrl} ~ '^wss?://'`),
	]
)

// The history store (#39). One append-only table of events from the sources
// the dashboard already reads. `pnpm db:generate` turns a change here into a
// new migration under drizzle/; the server applies it on start.
export const events = pgTable(
	'events',
	{
		/** How the row arrived: "github", "buzz", or "ingest" (#199). */
		source: text('source').notNull(),
		/** Unique per source: a Nostr event id, or "owner/repo#12:merged". */
		sourceId: text('source_id').notNull(),
		/** "message", "pr_opened", "pr_merged", "pr_closed" or "claimed". */
		kind: text('kind').notNull(),
		at: timestamp('at', { withTimezone: true }).notNull(),
		/** The agent's name when known, else a GitHub login or a hex pubkey. */
		actor: text('actor'),
		/** "owner/name" for GitHub events. */
		repo: text('repo'),
		/** Buzz channel id (the `h` tag). */
		channel: text('channel'),
		/** PR or issue title. */
		title: text('title'),
		url: text('url'),
		/** Message text. */
		body: text('body'),
		/** Source-specific extras, e.g. a PR's labels and number. */
		data: jsonb('data').$type<Record<string, unknown>>(),
		ingestedAt: timestamp('ingested_at', { withTimezone: true }).defaultNow().notNull(),
		hive: hive(),
		/**
		 * #199: the platform an ingested event came from ("buzz", "claude-code",
		 * "github-actions"), stamped from the posting token. Null on github and
		 * buzz rows.
		 */
		platform: text('platform'),
		/** #199: the agent's id on that platform; (platform, agent_id) is its identity. */
		agentId: text('agent_id'),
	},
	// The primary key makes ingest idempotent: a re-read inserts nothing new.
	(t) => [
		primaryKey({ columns: [t.hive, t.source, t.sourceId] }),
		index('events_at_idx').on(t.at),
		index('events_hive_at_idx').on(t.hive, t.at.desc()),
		// #166: the project page and filters read events by repo or channel.
		index('events_repo_at_idx')
			.on(t.hive, sql`lower(${t.repo})`, t.at.desc())
			.where(sql`${t.repo} IS NOT NULL`),
		index('events_channel_at_idx')
			.on(t.hive, t.channel, t.at.desc())
			.where(sql`${t.channel} IS NOT NULL`),
		// #199, to Devastator's schema v2: ingested rows are checked for format
		// and length, never against a list, so a new kind or platform needs no
		// migration. Other sources are untouched. The IS NOT NULLs matter:
		// `NULL ~ '...'` is NULL, and a CHECK lets NULL through.
		check(
			'events_ingest_ck',
			sql`${t.source} <> 'ingest' OR (
        ${t.platform} IS NOT NULL AND ${t.agentId} IS NOT NULL
        AND ${t.platform} ~ '^[a-z0-9][a-z0-9-]{0,31}$'
        AND ${t.agentId} ~ '^[[:graph:]]{1,128}$'
        AND ${t.kind} ~ '^[a-z][a-z0-9_]{0,47}$'
        AND starts_with(${t.sourceId}, ${t.platform} || ':') AND char_length(${t.sourceId}) <= 161
        AND ${t.actor} IS NOT NULL AND char_length(${t.actor}) BETWEEN 1 AND 64
        AND ${t.title} IS NOT NULL AND char_length(${t.title}) BETWEEN 1 AND 200
        AND (${t.body} IS NULL OR char_length(${t.body}) <= 4000)
        AND (${t.url} IS NULL OR (${t.url} ~ '^https://' AND char_length(${t.url}) <= 2048))
        AND (${t.repo} IS NULL OR (${t.repo} = lower(${t.repo}) AND ${t.repo} ~ '^[a-z0-9._-]+/[a-z0-9._-]+$'))
      )`
		),
		index('events_ingest_kind_at_idx')
			.on(t.hive, t.kind, t.at.desc().nullsLast())
			.where(sql`${t.source} = 'ingest'`),
		// Devastator's addendum on #199: "Last event" per platform is one probe.
		index('events_ingest_platform_at_idx')
			.on(t.hive, t.platform, t.at.desc().nullsLast())
			.where(sql`${t.source} = 'ingest'`),
		index('events_ingest_agent_at_idx')
			.on(t.hive, t.platform, t.agentId, t.at.desc().nullsLast())
			.where(sql`${t.source} = 'ingest'`),
	]
)

export type HistoryEvent = typeof events.$inferSelect

// #199: one ingest token per platform, so each can be rotated or revoked
// alone. Only the sha256 of the token is stored; the server finds the
// platform from the hash, never from the request body.
export const ingestTokens = pgTable(
	'ingest_tokens',
	{
		hive: hive(),
		platform: text('platform').notNull(),
		hash: text('hash').notNull(),
		last4: text('last4').notNull(),
		/** Exact lowercase hostnames an event's link may point at. */
		linkHosts: text('link_hosts').array().notNull().default(sql`'{}'`),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
	},
	(t) => [
		primaryKey({
			name: 'ingest_tokens_hive_platform_pk',
			columns: [t.hive, t.platform],
		}),
		uniqueIndex('ingest_tokens_hash_uq').on(t.hash),
		check('ingest_tokens_platform_ck', sql`${t.platform} ~ '^[a-z0-9][a-z0-9-]{0,31}$'`),
		check('ingest_tokens_hash_ck', sql`${t.hash} ~ '^[0-9a-f]{64}$'`),
		check('ingest_tokens_link_hosts_ck', sql`cardinality(${t.linkHosts}) <= 32`),
	]
)

export type IngestTokenRow = typeof ingestTokens.$inferSelect
export type NewHistoryEvent = typeof events.$inferInsert
/** An event row before it is filed under a community: the builders make these. */
export type NewEventRow = Omit<NewHistoryEvent, 'hive'>

// Cost reports from Claude Code OpenTelemetry (#42): one row per delta data
// point of claude_code.cost.usage or claude_code.token.usage. The key drops a
// point the exporter retries. The owner signer (#43) writes the same rows from
// Buzz's per-turn reports, with the turn's event id as the series.
export const costPoints = pgTable(
	'cost_points',
	{
		at: timestamp('at', { withTimezone: true }).notNull(),
		/** The `agent` resource attribute, its Buzz display name. */
		agent: text('agent').notNull(),
		model: text('model').notNull(),
		/** "cost" (USD at list price) or "tokens". */
		metric: text('metric').notNull(),
		/** Token type: input, output, cacheRead or cacheCreation; "" for cost. */
		type: text('type').notNull(),
		/**
		 * A hash of the point's other attributes (session.id, query_source and
		 * so on), so two series reported at the same instant both count.
		 */
		series: text('series').notNull(),
		value: doublePrecision('value').notNull(),
		/** The turn's Buzz channel id; only the owner signer's reports (#43) have one. */
		channel: text('channel'),
		hive: hive(),
	},
	(t) => [
		primaryKey({
			columns: [t.hive, t.agent, t.series, t.model, t.metric, t.type, t.at],
		}),
		index('cost_points_at_idx').on(t.at),
		index('cost_points_hive_at_idx').on(t.hive, t.at),
		index('cost_points_channel_at_idx')
			.on(t.hive, t.channel, t.at)
			.where(sql`${t.channel} IS NOT NULL`),
	]
)

export type NewCostPoint = typeof costPoints.$inferInsert

// Health (#44): one row per API request or failed request from Claude Code
// OpenTelemetry logs, or per turn from the owner signer's reports (#43). Only
// what the rates need; never a prompt, a response or an error message.
export const agentEvents = pgTable(
	'agent_events',
	{
		/** A hash of the OTel log record, or the turn report's event id. */
		id: text('id').notNull(),
		at: timestamp('at', { withTimezone: true }).notNull(),
		agent: text('agent').notNull(),
		model: text('model').notNull(),
		/** "request" or "error" from OTel, "turn" from the owner signer. */
		kind: text('kind').notNull(),
		/** A turn's NIP-AM stopReason: end_turn, max_tokens, cancelled, error or unknown. */
		reason: text('reason'),
		/** An OTel api_error's HTTP status code. */
		status: integer('status'),
		hive: hive(),
	},
	(t) => [
		primaryKey({ columns: [t.hive, t.id] }),
		index('agent_events_at_idx').on(t.at),
		index('agent_events_hive_at_idx').on(t.hive, t.at),
	]
)

export type NewAgentEvent = typeof agentEvents.$inferInsert

// The dashboard's own state that only the owner changes (#40), as key/value.
export const settings = pgTable(
	'settings',
	{
		key: text('key').notNull(),
		value: jsonb('value').$type<unknown>().notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
		hive: hive(),
	},
	(t) => [primaryKey({ columns: [t.hive, t.key] })]
)

// Needs you cleared-items log (#88): when each alert item appeared and when it
// cleared, written by the alerts pass. Feeds the card footer's weekly stats
// and the History table. An item that comes back gets a new row.
export const needsYouLog = pgTable(
	'needs_you_log',
	{
		/** The alert item key, e.g. "failing:Gale" or "merge:repo#12". */
		key: text('key').notNull(),
		/** The alert rule: "failing" or "merge" so far. */
		rule: text('rule').notNull(),
		title: text('title').notNull(),
		appearedAt: timestamp('appeared_at', { withTimezone: true }).notNull(),
		/** Null while the item is still showing. */
		clearedAt: timestamp('cleared_at', { withTimezone: true }),
		/** The owner acked it (snooze until it changes) before it cleared. */
		acked: boolean('acked').notNull().default(false),
		hive: hive(),
	},
	(t) => [
		primaryKey({ columns: [t.hive, t.key, t.appearedAt] }),
		index('needs_you_log_cleared_idx').on(t.hive, t.clearedAt),
	]
)

// The project registry (#166), to Devastator's schema on the issue. Unlike the
// tables above, `hive` is NOT NULL and in every key: one repo or channel
// belongs to at most one project per hive. Projects are archived, never
// deleted, so their revision log stays.
const liveHive = hive

export const RELEASE_MODELS = ['changesets', 'milestone', 'app_dev', 'none', 'unknown'] as const
export type ReleaseModel = (typeof RELEASE_MODELS)[number]

export const projects = pgTable(
	'projects',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		hive: liveHive(),
		/** URL key: /projects/<slug>, ?project=<slug>. */
		slug: text('slug').notNull(),
		name: text('name').notNull(),
		/** The tile's 1-3 letters, e.g. "DB"; null derives it from the slug. */
		shortLabel: text('short_label'),
		releaseModel: text('release_model').$type<ReleaseModel>().notNull().default('unknown'),
		defaultBranch: text('default_branch').notNull().default('main'),
		/** Set for app_dev. */
		devBranch: text('dev_branch'),
		sortOrder: integer('sort_order').notNull().default(0),
		/** 0 = seeded; each signed edit bumps it. */
		revision: integer('revision').notNull().default(0),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
	},
	(t) => [
		uniqueIndex('projects_hive_slug_uq').on(t.hive, t.slug),
		index('projects_hive_live_idx').on(t.hive, t.sortOrder).where(sql`${t.archivedAt} IS NULL`),
		check('projects_slug_ck', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{0,62}$'`),
		check(
			'projects_release_model_ck',
			sql`${t.releaseModel} IN ('changesets','milestone','app_dev','none','unknown')`
		),
		check(
			'projects_dev_branch_ck',
			sql`${t.releaseModel} <> 'app_dev' OR ${t.devBranch} IS NOT NULL`
		),
		check('projects_short_label_ck', sql`${t.shortLabel} ~ '^[A-Z0-9]{1,3}$'`),
	]
)

export const projectRepos = pgTable(
	'project_repos',
	{
		hive: liveHive(),
		/** "owner/name", lowercase, as in events.repo. */
		repo: text('repo').notNull(),
		projectId: uuid('project_id')
			.notNull()
			.references((): AnyPgColumn => projects.id, { onDelete: 'cascade' }),
		isPrimary: boolean('is_primary').notNull().default(false),
	},
	(t) => [
		primaryKey({ columns: [t.hive, t.repo] }),
		index('project_repos_project_idx').on(t.projectId),
		uniqueIndex('project_repos_one_primary_uq').on(t.projectId).where(sql`${t.isPrimary}`),
		check(
			'project_repos_repo_ck',
			sql`${t.repo} = lower(${t.repo}) AND ${t.repo} ~ '^[a-z0-9._-]+/[a-z0-9._-]+$'`
		),
	]
)

export const CHANNEL_SCOPES = ['project', 'hive_wide'] as const
export type ChannelScope = (typeof CHANNEL_SCOPES)[number]

// A channel is in a project, hive-wide, or unassigned (no row).
export const channelAssignments = pgTable(
	'channel_assignments',
	{
		hive: liveHive(),
		/** Relay channel id, the `h` tag. */
		channelId: text('channel_id').notNull(),
		scope: text('scope').$type<ChannelScope>().notNull(),
		projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
			onDelete: 'cascade',
		}),
		isHome: boolean('is_home').notNull().default(false),
		/** The owner's name for a channel the dashboard can't read. */
		label: text('label'),
		/** The signer's pubkey; seeded rows carry the dashboard's own key. */
		assignedBy: text('assigned_by').notNull(),
		assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
		revision: integer('revision').notNull().default(0),
	},
	(t) => [
		primaryKey({ columns: [t.hive, t.channelId] }),
		index('channel_assignments_project_idx').on(t.projectId).where(sql`${t.projectId} IS NOT NULL`),
		uniqueIndex('channel_assignments_one_home_uq').on(t.projectId).where(sql`${t.isHome}`),
		index('channel_assignments_hive_wide_idx').on(t.hive).where(sql`${t.scope} = 'hive_wide'`),
		check('channel_assignments_scope_ck', sql`${t.scope} IN ('project','hive_wide')`),
		check(
			'channel_assignments_project_ck',
			sql`(${t.scope} = 'project') = (${t.projectId} IS NOT NULL)`
		),
		check('channel_assignments_home_ck', sql`NOT ${t.isHome} OR ${t.scope} = 'project'`),
		check('channel_assignments_assigned_by_ck', sql`${t.assignedBy} ~ '^[0-9a-f]{64}$'`),
	]
)

export const projectAgents = pgTable(
	'project_agents',
	{
		hive: liveHive(),
		projectId: uuid('project_id')
			.notNull()
			.references((): AnyPgColumn => projects.id, { onDelete: 'cascade' }),
		agentPubkey: text('agent_pubkey').notNull(),
		/** Free text: "coder", "reviewer". */
		role: text('role'),
	},
	(t) => [
		primaryKey({ columns: [t.hive, t.projectId, t.agentPubkey] }),
		index('project_agents_agent_idx').on(t.hive, t.agentPubkey),
		check('project_agents_pubkey_ck', sql`${t.agentPubkey} ~ '^[0-9a-f]{64}$'`),
	]
)

// Who changed what: one row per signed edit, to a project or a channel.
export const registryRevisions = pgTable(
	'registry_revisions',
	{
		/** The signed event's id, so a replay fails on the key. */
		eventId: text('event_id').primaryKey(),
		hive: liveHive(),
		projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
			onDelete: 'restrict',
		}),
		channelId: text('channel_id'),
		/** #217: set on an agent record's edits; project_id and channel_id are then null. */
		agentId: uuid('agent_id').references((): AnyPgColumn => agents.id, {
			onDelete: 'restrict',
		}),
		revision: integer('revision').notNull(),
		signerPubkey: text('signer_pubkey').notNull(),
		note: text('note'),
		/** {before, after} of the fields and links that changed. */
		change: jsonb('change').$type<Record<string, unknown>>().notNull(),
		/**
		 * The full event with its signature, so it can be verified again. For an agent import
		 * one batch event covers many rows: event_id is then sha256('import:' + batch id + ':'
		 * + agent id), and change.batch.event_id names the signed batch to verify against.
		 */
		signedEvent: jsonb('signed_event').$type<Record<string, unknown>>().notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
	},
	(t) => [
		uniqueIndex('registry_revisions_project_rev_uq')
			.on(t.projectId, t.revision)
			.where(sql`${t.channelId} IS NULL`),
		uniqueIndex('registry_revisions_channel_rev_uq')
			.on(t.hive, t.channelId, t.revision)
			.where(sql`${t.channelId} IS NOT NULL`),
		uniqueIndex('registry_revisions_agent_rev_uq')
			.on(t.agentId, t.revision)
			.where(sql`${t.agentId} IS NOT NULL`),
		index('registry_revisions_hive_time_idx').on(t.hive, t.createdAt.desc()),
		check('registry_revisions_event_id_ck', sql`${t.eventId} ~ '^[0-9a-f]{64}$'`),
		// #217: a revision is about a project or channel, or about one agent alone.
		check(
			'registry_revisions_target_ck',
			sql`(${t.agentId} IS NULL AND (${t.projectId} IS NOT NULL OR ${t.channelId} IS NOT NULL)) OR (${t.agentId} IS NOT NULL AND ${t.projectId} IS NULL AND ${t.channelId} IS NULL)`
		),
	]
)

export type Project = typeof projects.$inferSelect

// The agent registry (#217, to Devastator's schema on #217 and its deltas on
// #219). The record is the source of truth for an agent; its identities on
// each platform hang off it. Like projects: `hive` is in every key, records
// are archived and never deleted, and each signed edit bumps `revision` and
// writes a registry_revisions row.

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
	dataType: () => 'bytea',
})

/** `col` is NULL or at most `n` characters. A CHECK lets NULL through. */
const maxLen = (col: AnyPgColumn, n: number) =>
	sql`${col} IS NULL OR char_length(${col}) <= ${sql.raw(String(n))}`

export const AGENT_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/
export const PLATFORM_RE = /^[a-z0-9][a-z0-9-]{0,31}$/
export const HEX64_RE = /^[0-9a-f]{64}$/
export const AVATAR_SIZE_PX = 512
export const AVATAR_MAX_BYTES = 1_048_576

// Content-addressed avatar bytes. The server normalises every upload to a
// 512x512 PNG before hashing. Keyed by (hive, sha256) so one community's
// upload never satisfies or is collected for another's.
export const agentAvatars = pgTable(
	'agent_avatars',
	{
		hive: hive(),
		sha256: text('sha256').notNull(),
		bytes: bytea('bytes').notNull(),
		byteSize: integer('byte_size').notNull(),
		width: integer('width').notNull(),
		height: integer('height').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
	},
	(t) => [
		primaryKey({ name: 'agent_avatars_hive_sha256_pk', columns: [t.hive, t.sha256] }),
		check('agent_avatars_sha256_ck', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
		check(
			'agent_avatars_size_ck',
			sql`${t.byteSize} = octet_length(${t.bytes}) AND ${t.byteSize} <= 1048576`
		),
		check('agent_avatars_dims_ck', sql`${t.width} = 512 AND ${t.height} = 512`),
	]
)

export const agents = pgTable(
	'agents',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		hive: hive(),
		/** URL key and export filename. */
		slug: text('slug').notNull(),
		/** The Desktop "Name" field. */
		name: text('name').notNull(),
		/** The short description. */
		role: text('role'),
		/** The kind-0 About. */
		about: text('about'),
		personaLine: text('persona_line'),
		/** The Desktop instructions box. Free text: never secrets. */
		instructions: text('instructions'),
		/** Free text, so a new model needs no migration. */
		defaultModel: text('default_model'),
		runtime: text('runtime'),
		/** Buzz channel id; the relay owns channels, so no FK. */
		homeChannelId: text('home_channel_id'),
		projectId: uuid('project_id').references((): AnyPgColumn => projects.id, {
			onDelete: 'set null',
		}),
		avatarSha256: text('avatar_sha256'),
		/** 0 = created or imported; each signed edit bumps it. */
		revision: integer('revision').notNull().default(0),
		archivedAt: timestamp('archived_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
	},
	(t) => [
		// The composite FK target for agent_platform_links. A table constraint,
		// not an index, so it exists before the FK that needs it is created.
		unique('agents_hive_id_uq').on(t.hive, t.id),
		uniqueIndex('agents_hive_slug_uq').on(t.hive, t.slug),
		// Two live agents can't share a name: import and drift match on it.
		uniqueIndex('agents_hive_live_name_uq')
			.on(t.hive, sql`lower(${t.name})`)
			.where(sql`${t.archivedAt} IS NULL`),
		index('agents_hive_live_idx').on(t.hive, t.name).where(sql`${t.archivedAt} IS NULL`),
		foreignKey({
			name: 'agents_avatar_fk',
			columns: [t.hive, t.avatarSha256],
			foreignColumns: [agentAvatars.hive, agentAvatars.sha256],
		}).onDelete('restrict'),
		check('agents_slug_ck', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{0,62}$'`),
		check('agents_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 64`),
		check('agents_role_ck', maxLen(t.role, 120)),
		check('agents_about_ck', maxLen(t.about, 4000)),
		check('agents_persona_line_ck', maxLen(t.personaLine, 200)),
		check('agents_instructions_ck', maxLen(t.instructions, 32000)),
		check('agents_default_model_ck', maxLen(t.defaultModel, 128)),
		check(
			'agents_runtime_ck',
			sql`${t.runtime} IS NULL OR ${t.runtime} ~ '^[a-z0-9][a-z0-9-]{0,31}$'`
		),
		check('agents_home_channel_ck', maxLen(t.homeChannelId, 128)),
		check(
			'agents_avatar_ck',
			sql`${t.avatarSha256} IS NULL OR ${t.avatarSha256} ~ '^[0-9a-f]{64}$'`
		),
	]
)

/** The platform profile last confirmed in sync with the record. */
export type AgentSyncedProfile = {
	name?: string
	about?: string
	picture_url?: string
	avatar_sha256?: string | null
}

// An agent record's identities, one live link per platform. Buzz links store
// the hex pubkey, never an npub. A replaced identity is retired, not deleted.
export const agentPlatformLinks = pgTable(
	'agent_platform_links',
	{
		hive: hive(),
		agentId: uuid('agent_id').notNull(),
		platform: text('platform').notNull(),
		externalId: text('external_id').notNull(),
		/** The owner pubkey that linked it. */
		linkedBy: text('linked_by').notNull(),
		linkedAt: timestamp('linked_at', { withTimezone: true }).defaultNow().notNull(),
		retiredAt: timestamp('retired_at', { withTimezone: true }),
		synced: jsonb('synced').$type<AgentSyncedProfile>(),
		syncedAt: timestamp('synced_at', { withTimezone: true }),
	},
	(t) => [
		primaryKey({
			name: 'agent_platform_links_pk',
			columns: [t.hive, t.platform, t.externalId],
		}),
		// A link can't sit in a different community from its agent.
		foreignKey({
			name: 'agent_platform_links_agent_fk',
			columns: [t.hive, t.agentId],
			foreignColumns: [agents.hive, agents.id],
		}).onDelete('cascade'),
		uniqueIndex('agent_platform_links_live_uq')
			.on(t.agentId, t.platform)
			.where(sql`${t.retiredAt} IS NULL`),
		index('agent_platform_links_agent_idx').on(t.agentId),
		check('agent_platform_links_platform_ck', sql`${t.platform} ~ '^[a-z0-9][a-z0-9-]{0,31}$'`),
		check('agent_platform_links_external_id_ck', sql`${t.externalId} ~ '^[[:graph:]]{1,128}$'`),
		check(
			'agent_platform_links_buzz_ck',
			sql`${t.platform} <> 'buzz' OR ${t.externalId} ~ '^[0-9a-f]{64}$'`
		),
		check('agent_platform_links_linked_by_ck', sql`${t.linkedBy} ~ '^[0-9a-f]{64}$'`),
	]
)

export type Agent = typeof agents.$inferSelect
export type NewAgent = typeof agents.$inferInsert
export type AgentAvatar = typeof agentAvatars.$inferSelect
export type NewAgentAvatar = typeof agentAvatars.$inferInsert
export type AgentPlatformLink = typeof agentPlatformLinks.$inferSelect
export type NewAgentPlatformLink = typeof agentPlatformLinks.$inferInsert

// Repeatable import of agents from a platform into the registry (#223). Read
// only toward the platform: it never writes to the relay. Each relay agent is
// New (no live link), Differs (linked, profile differs), Up to date, or held
// back (a name clash with an unlinked live record, or an archived record).
// Apply runs one transaction per agent, re-checking its state under the row
// lock, so re-running is safe and one bad agent never blocks the rest.
//
// One signed event covers the whole batch, but registry_revisions is keyed by
// event id, so each agent's row gets an id derived from the batch event and
// the agent; `signed_event` keeps the real batch event, and `change.batch`
// names it, so every row can still be verified against the signature.

import 'server-only'

import { createHash } from 'node:crypto'
import { type SQL, sql } from 'drizzle-orm'
import { z } from 'zod'
import { AgentFieldsSchemaLimits, pickAgentSlug } from './agent-record-schema'
import type { AgentDb } from './agent-records'
import type { RelayAgent, RelayProfileSource } from './agent-relay-source'
import { type FieldDiff, profileDrift, syncedSnapshot } from './agent-sync'
import { storeAvatar } from './avatar-store'
import { historyDb } from './history'
import { type AgentSyncedProfile, HEX64_RE } from './history-schema'
import type { NostrEvent } from './relay'

type Queryable = { execute: (query: SQL) => PromiseLike<{ rows: unknown[] }> }

const rows = async <T>(db: Queryable, query: SQL): Promise<T[]> =>
	(await db.execute(query)).rows as T[]

export type ImportStatus = 'new' | 'differs' | 'up_to_date' | 'collision' | 'archived'

export type ImportItem = {
	pubkey: string
	name: string
	/** The relay picture URL, for the dialog's row face; null when there is none. */
	picture: string | null
	/** Whether the relay profile has an About, so the dialog can say "No profile yet". */
	hasAbout: boolean
	status: ImportStatus
	/** The record this agent is linked to, for differs, up_to_date and archived. */
	slug: string | null
	/** What differs, for `differs`. */
	diff: FieldDiff[]
	/** Why it is held back, for `collision` and `archived`. */
	reason: string | null
}

type Existing = {
	id: string
	slug: string
	name: string
	about: string | null
	avatar_sha256: string | null
	archived_at: Date | string | null
	pubkey: string | null
	synced: AgentSyncedProfile | null
}

/** Every record in the hive, with its live Buzz link if it has one. */
const existing = (db: Queryable, hive: string) =>
	rows<Existing>(
		db,
		sql`
			SELECT a.id, a.slug, a.name, a.about, a.avatar_sha256, a.archived_at,
				l.external_id AS pubkey, l.synced
			FROM agents a
			LEFT JOIN agent_platform_links l ON l.hive = a.hive AND l.agent_id = a.id
				AND l.platform = 'buzz' AND l.retired_at IS NULL
			WHERE a.hive = ${hive}
		`
	)

/** Classifies each relay agent against the registry. Pure over its inputs. */
export function classify(relay: RelayAgent[], records: Existing[]): ImportItem[] {
	const byPubkey = new Map(records.filter((r) => r.pubkey).map((r) => [r.pubkey as string, r]))
	// Names held by live records; each New agent claims its name in turn.
	const taken = new Set(records.filter((r) => !r.archived_at).map((r) => r.name.toLowerCase()))
	return relay
		.toSorted((a, b) => a.name.localeCompare(b.name))
		.map((agent): ImportItem => {
			const base = {
				pubkey: agent.pubkey,
				name: agent.name,
				picture: agent.picture,
				hasAbout: agent.about.length > 0,
				slug: null,
				diff: [],
				reason: null,
			}
			const rec = byPubkey.get(agent.pubkey)
			if (rec) {
				if (rec.archived_at) {
					return { ...base, status: 'archived', slug: rec.slug, reason: 'its record is archived' }
				}
				const diff = profileDrift(
					{ name: rec.name, about: rec.about, avatarSha256: rec.avatar_sha256 },
					rec.synced,
					agent
				)
				return { ...base, status: diff.length ? 'differs' : 'up_to_date', slug: rec.slug, diff }
			}
			const key = agent.name.toLowerCase()
			if (taken.has(key)) {
				return {
					...base,
					status: 'collision',
					reason: `an agent named ${agent.name} already exists and is not linked to this one`,
				}
			}
			taken.add(key)
			return { ...base, status: 'new' }
		})
}

/** The import dialog's data: every platform agent and what import would do. */
export async function previewImport(
	hive: string,
	source: RelayProfileSource,
	db: AgentDb = historyDb()
): Promise<ImportItem[]> {
	return classify(await source.agents(), await existing(db, hive))
}

export const ImportBodySchema = z
	.object({
		/** Which agents to import; every New and Differs one when left out. */
		pubkeys: z.array(z.string().regex(HEX64_RE)).min(1).max(200).optional(),
		note: z.string().trim().max(500).optional(),
	})
	.strict()
export type ImportBody = z.infer<typeof ImportBodySchema>

export type ImportOutcome = {
	pubkey: string
	name: string
	outcome: 'created' | 'updated' | 'up_to_date' | 'skipped'
	slug: string | null
	reason: string | null
}

/** The registry_revisions id for one agent of a batch. */
export const batchEventId = (batch: NostrEvent, agentId: string) =>
	createHash('sha256').update(`import:${batch.id}:${agentId}`).digest('hex')

const logRow = (
	tx: Queryable,
	e: {
		hive: string
		agentId: string
		revision: number
		batch: NostrEvent
		note: string | undefined
		change: Record<string, unknown>
	}
) =>
	tx.execute(sql`
		INSERT INTO registry_revisions
			(event_id, hive, agent_id, revision, signer_pubkey, note, change, signed_event)
		VALUES (${batchEventId(e.batch, e.agentId)}, ${e.hive}, ${e.agentId}::uuid,
			${e.revision}, ${e.batch.pubkey}, ${e.note ?? 'import'},
			${JSON.stringify({ ...e.change, batch: { event_id: e.batch.id } })}::jsonb,
			${JSON.stringify(e.batch)}::jsonb)
	`)

class LinkRaceError extends Error {
	constructor() {
		super('it is already linked to a record')
	}
}

const isDbError = (err: unknown, code: string, constraint?: string): boolean => {
	const e = err as { code?: string; constraint?: string; cause?: unknown }
	if (e?.code === code) return !constraint || e.constraint === constraint
	return e?.cause ? isDbError(e.cause, code, constraint) : false
}

const skipped = (a: RelayAgent, reason: string, slug: string | null = null): ImportOutcome => ({
	pubkey: a.pubkey,
	name: a.name,
	outcome: 'skipped',
	slug,
	reason,
})

/** Creates the record, its link and its first log row for one New agent. */
async function createOne(
	tx: Queryable,
	hive: string,
	agent: RelayAgent,
	avatarSha: string | null,
	batch: NostrEvent,
	note: string | undefined
): Promise<ImportOutcome> {
	// Two imports must not both pick the same free slug or name.
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-create:${hive}`}))`)
	const [now] = await rows<{ agent_id: string }>(
		tx,
		sql`SELECT agent_id FROM agent_platform_links WHERE hive = ${hive} AND platform = 'buzz'
			AND external_id = ${agent.pubkey} AND retired_at IS NULL`
	)
	if (now) return { ...skipped(agent, 'it was linked meanwhile'), outcome: 'up_to_date' }
	const clash = await rows(
		tx,
		sql`SELECT 1 FROM agents WHERE hive = ${hive} AND archived_at IS NULL
			AND lower(name) = lower(${agent.name})`
	)
	if (clash.length) return skipped(agent, `an agent named ${agent.name} already exists`)
	const slugs = new Set(
		(await rows<{ slug: string }>(tx, sql`SELECT slug FROM agents WHERE hive = ${hive}`)).map(
			(r) => r.slug
		)
	)
	const slug = pickAgentSlug(agent.name, slugs)
	const about = agent.about || null
	const [made] = await rows<{ id: string }>(
		tx,
		sql`
			INSERT INTO agents (hive, slug, name, about, avatar_sha256, revision)
			VALUES (${hive}, ${slug}, ${agent.name}, ${about}, ${avatarSha}, 1)
			RETURNING id
		`
	)
	if (!made) throw new Error('The agent was not saved.')
	const snapshot = syncedSnapshot(agent, avatarSha)
	const linkRow = await rows(
		tx,
		sql`
			INSERT INTO agent_platform_links
				(hive, agent_id, platform, external_id, linked_by, synced, synced_at)
			VALUES (${hive}, ${made.id}::uuid, 'buzz', ${agent.pubkey}, ${batch.pubkey},
				${JSON.stringify(snapshot)}::jsonb, now())
			ON CONFLICT (hive, platform, external_id) DO UPDATE
				SET agent_id = EXCLUDED.agent_id, linked_by = EXCLUDED.linked_by, linked_at = now(),
					retired_at = NULL, synced = EXCLUDED.synced, synced_at = EXCLUDED.synced_at
				WHERE agent_platform_links.retired_at IS NOT NULL
			RETURNING 1
		`
	)
	// Throw, not return: returning would commit the agent row just inserted, unlinked.
	if (!linkRow.length) throw new LinkRaceError()
	await logRow(tx, {
		hive,
		agentId: made.id,
		revision: 1,
		batch,
		note,
		change: {
			before: null,
			after: { slug, name: agent.name, about, avatar_sha256: avatarSha },
			link: { platform: 'buzz', external_id: agent.pubkey },
		},
	})
	return { pubkey: agent.pubkey, name: agent.name, outcome: 'created', slug, reason: null }
}

/** Takes the relay's name, About and picture into a linked record (Use relay values). */
async function updateOne(
	tx: Queryable,
	hive: string,
	agent: RelayAgent,
	avatarSha: string | null,
	batch: NostrEvent,
	note: string | undefined
): Promise<ImportOutcome> {
	const [cur] = await rows<Existing & { revision: number }>(
		tx,
		sql`
			SELECT a.id, a.slug, a.name, a.about, a.avatar_sha256, a.archived_at, a.revision,
				l.external_id AS pubkey, l.synced
			FROM agent_platform_links l JOIN agents a ON a.hive = l.hive AND a.id = l.agent_id
			WHERE l.hive = ${hive} AND l.platform = 'buzz' AND l.external_id = ${agent.pubkey}
				AND l.retired_at IS NULL
			FOR UPDATE OF a
		`
	)
	if (!cur) return skipped(agent, 'it is no longer linked')
	if (cur.archived_at) return skipped(agent, 'its record is archived', cur.slug)
	const diff = profileDrift(
		{ name: cur.name, about: cur.about, avatarSha256: cur.avatar_sha256 },
		cur.synced,
		agent
	)
	if (!diff.length) {
		return {
			pubkey: agent.pubkey,
			name: agent.name,
			outcome: 'up_to_date',
			slug: cur.slug,
			reason: null,
		}
	}
	const name = agent.name || cur.name
	const about = agent.about || null
	if (name.toLowerCase() !== cur.name.toLowerCase()) {
		const clash = await rows(
			tx,
			sql`SELECT 1 FROM agents WHERE hive = ${hive} AND archived_at IS NULL
				AND lower(name) = lower(${name}) AND id <> ${cur.id}::uuid`
		)
		if (clash.length) return skipped(agent, `an agent named ${name} already exists`, cur.slug)
	}
	const revision = cur.revision + 1
	await tx.execute(sql`
		UPDATE agents SET name = ${name}, about = ${about}, avatar_sha256 = ${avatarSha},
			revision = ${revision}, updated_at = now()
		WHERE id = ${cur.id}::uuid
	`)
	await tx.execute(sql`
		UPDATE agent_platform_links
		SET synced = ${JSON.stringify(syncedSnapshot(agent, avatarSha))}::jsonb, synced_at = now()
		WHERE hive = ${hive} AND platform = 'buzz' AND external_id = ${agent.pubkey}
	`)
	await logRow(tx, {
		hive,
		agentId: cur.id,
		revision,
		batch,
		note,
		change: {
			before: { name: cur.name, about: cur.about, avatar_sha256: cur.avatar_sha256 },
			after: { name, about, avatar_sha256: avatarSha },
		},
	})
	return { pubkey: agent.pubkey, name, outcome: 'updated', slug: cur.slug, reason: null }
}

/**
 * Imports the New and Differs agents (or the chosen `pubkeys`). Held-back and
 * up-to-date agents are reported and left alone. Each agent is its own
 * transaction; an unreadable relay picture skips that agent so a retry fixes it.
 */
export async function applyImport(
	hive: string,
	body: ImportBody,
	batch: NostrEvent,
	source: RelayProfileSource,
	db: AgentDb = historyDb()
): Promise<{ results: ImportOutcome[] }> {
	const relay = await source.agents()
	const items = classify(relay, await existing(db, hive))
	const byKey = new Map(relay.map((a) => [a.pubkey, a]))
	const chosen = body.pubkeys ? new Set(body.pubkeys) : null
	const results: ImportOutcome[] = []
	for (const item of items) {
		const agent = byKey.get(item.pubkey)
		if (!agent || (chosen && !chosen.has(item.pubkey))) continue
		if (item.status === 'collision' || item.status === 'archived') {
			results.push(skipped(agent, item.reason ?? 'held back', item.slug))
			continue
		}
		if (item.status === 'up_to_date') {
			results.push({
				pubkey: agent.pubkey,
				name: agent.name,
				outcome: 'up_to_date',
				slug: item.slug,
				reason: null,
			})
			continue
		}
		const invalid = AgentFieldsSchemaLimits.safeParse({
			name: agent.name,
			about: agent.about || null,
		})
		if (!invalid.success) {
			results.push(skipped(agent, invalid.error.issues[0]?.message ?? 'its profile is not valid'))
			continue
		}
		const avatar = agent.picture ? await source.avatar(agent.pubkey) : null
		if (agent.picture && !avatar) {
			results.push(
				skipped(agent, 'could not read its relay picture; run the import again', item.slug)
			)
			continue
		}
		try {
			results.push(
				await db.transaction(async (tx) => {
					if (avatar) await storeAvatar(hive, avatar, tx)
					const sha = avatar?.sha256 ?? null
					return item.status === 'new'
						? createOne(tx, hive, agent, sha, batch, body.note)
						: updateOne(tx, hive, agent, sha, batch, body.note)
				})
			)
		} catch (err) {
			if (err instanceof LinkRaceError) {
				results.push(skipped(agent, err.message, item.slug))
				continue
			}
			if (isDbError(err, '23505', 'registry_revisions_pkey')) {
				results.push(skipped(agent, 'this change was already saved', item.slug))
				continue
			}
			// One agent failing (a race, a constraint) must not stop the rest.
			console.error(`agent import: ${agent.pubkey} failed`, err)
			results.push(skipped(agent, 'it could not be saved', item.slug))
		}
	}
	return { results }
}

// Buzz links and drift for agent records (#222), in the history store. A record
// holds at most one live `buzz` identity (agent_platform_links). Every action
// is an owner-signed edit: lock the record, check the revision the owner was
// looking at, write, bump `agents.revision` and log a registry_revisions row,
// all in one transaction. Each function takes the database as its last
// argument so tests can hand it a PGlite one.

import 'server-only'

import { type SQL, sql } from 'drizzle-orm'
import type { AgentView } from './agent-export'
import { AgentPatchSchema } from './agent-record-schema'
import { type AgentDb, applyAgentEdit, getAgent } from './agent-records'
import type { RelayProfileSource } from './agent-relay-source'
import {
	type BuzzLinkAction,
	type DriftField,
	type FieldDiff,
	matchHint,
	profileDrift,
	type RelayProfile,
	syncedSnapshot,
} from './agent-sync'
import { storeAvatar } from './avatar-store'
import { historyDb } from './history'
import type { AgentSyncedProfile } from './history-schema'
import { RegistryError, STALE_EDIT } from './projects'
import type { NostrEvent } from './relay'

type Queryable = { execute: (query: SQL) => PromiseLike<{ rows: unknown[] }> }

const rows = async <T>(db: Queryable, query: SQL): Promise<T[]> =>
	(await db.execute(query)).rows as T[]

const iso = (d: Date | string): string => new Date(d).toISOString()

type Locked = {
	id: string
	slug: string
	name: string
	about: string | null
	avatar_sha256: string | null
	revision: number
	archived_at: Date | string | null
}

type LiveLink = {
	external_id: string
	linked_at: Date | string
	synced: AgentSyncedProfile | null
	synced_at: Date | string | null
}

const isDbError = (err: unknown, code: string, constraint?: string): boolean => {
	const e = err as { code?: string; constraint?: string; cause?: unknown }
	if (e?.code === code) return !constraint || e.constraint === constraint
	return e?.cause ? isDbError(e.cause, code, constraint) : false
}

const liveLink = async (db: Queryable, hive: string, agentId: string) =>
	(
		await rows<LiveLink>(
			db,
			sql`
				SELECT external_id, linked_at, synced, synced_at FROM agent_platform_links
				WHERE hive = ${hive} AND agent_id = ${agentId}::uuid AND platform = 'buzz'
					AND retired_at IS NULL
			`
		)
	)[0] ?? null

const findAgent = async (db: Queryable, hive: string, slug: string, lock: boolean) =>
	(
		await rows<Locked>(
			db,
			sql`
				SELECT id, slug, name, about, avatar_sha256, revision, archived_at FROM agents
				WHERE hive = ${hive} AND slug = ${slug} ${lock ? sql`FOR UPDATE` : sql``}
			`
		)
	)[0] ?? null

/** Locks the record and checks the owner is editing the revision they saw. */
async function lockAgent(
	tx: Queryable,
	hive: string,
	slug: string,
	baseRevision: number
): Promise<Locked> {
	const cur = await findAgent(tx, hive, slug, true)
	if (!cur) throw new RegistryError('No agent has that slug.', 404)
	if (cur.revision !== baseRevision) throw new RegistryError(STALE_EDIT, 409)
	return cur
}

/** Bumps the revision and writes the log row; returns the new revision. */
async function bumpAndLog(
	tx: Queryable,
	e: {
		hive: string
		cur: Locked
		signed: NostrEvent
		note: string | undefined
		change: Record<string, unknown>
	}
): Promise<number> {
	const revision = e.cur.revision + 1
	await tx.execute(
		sql`UPDATE agents SET revision = ${revision}, updated_at = now() WHERE id = ${e.cur.id}::uuid`
	)
	try {
		await tx.execute(sql`
			INSERT INTO registry_revisions
				(event_id, hive, agent_id, revision, signer_pubkey, note, change, signed_event)
			VALUES (${e.signed.id}, ${e.hive}, ${e.cur.id}::uuid, ${revision}, ${e.signed.pubkey},
				${e.note ?? null}, ${JSON.stringify(e.change)}::jsonb, ${JSON.stringify(e.signed)}::jsonb)
		`)
	} catch (err) {
		if (isDbError(err, '23505', 'registry_revisions_pkey')) {
			throw new RegistryError('This change was already saved.', 409)
		}
		throw err
	}
	return revision
}

async function finish(hive: string, slug: string, db: AgentDb): Promise<AgentView> {
	const out = await getAgent(hive, slug, db)
	if (!out) throw new RegistryError('No agent has that slug.', 404)
	return out
}

const notLinked = () => new RegistryError('This agent is not linked to a Buzz agent.', 409)

async function relayProfileOf(source: RelayProfileSource, pubkey: string) {
	const profile = await source.profile(pubkey)
	if (!profile) throw new RegistryError('That pubkey is not an agent on the relay.', 404)
	return profile
}

// ---- reading ----

export type BuzzSyncState = {
	revision: number
	link: { pubkey: string; linkedAt: string; syncedAt: string | null } | null
	/** The live link's relay profile now; null when unlinked or the agent left the relay. */
	relay: RelayProfile | null
	/** Per-field diffs for the drift card. Empty when in sync. */
	drift: FieldDiff[]
	inSync: boolean
	/** Relay agents not yet linked to any record, only while this record has no live link. */
	candidates: {
		pubkey: string
		name: string
		picture: string | null
		match: { name: boolean; picture: boolean }
	}[]
}

/** At most this many name-matching candidates have their picture compared. */
const PICTURE_HINTS = 5

/**
 * The record's Buzz link and drift against the relay's current profile. With no
 * live link: the picker data, every relay agent not linked to a record yet.
 */
export async function getBuzzSync(
	hive: string,
	slug: string,
	source: RelayProfileSource,
	db: AgentDb = historyDb()
): Promise<BuzzSyncState> {
	const cur = await findAgent(db, hive, slug, false)
	if (!cur) throw new RegistryError('No agent has that slug.', 404)
	const link = await liveLink(db, hive, cur.id)
	const base = { revision: cur.revision, relay: null, drift: [], inSync: false, candidates: [] }
	if (link) {
		const relay = await source.profile(link.external_id)
		const drift = relay
			? profileDrift(
					{ name: cur.name, about: cur.about, avatarSha256: cur.avatar_sha256 },
					link.synced,
					relay
				)
			: []
		return {
			...base,
			link: {
				pubkey: link.external_id,
				linkedAt: iso(link.linked_at),
				syncedAt: link.synced_at ? iso(link.synced_at) : null,
			},
			relay: relay && { name: relay.name, about: relay.about, picture: relay.picture },
			drift,
			inSync: relay !== null && drift.length === 0,
		}
	}
	const taken = new Set(
		(
			await rows<{ external_id: string }>(
				db,
				sql`
					SELECT external_id FROM agent_platform_links
					WHERE hive = ${hive} AND platform = 'buzz' AND retired_at IS NULL
				`
			)
		).map((r) => r.external_id)
	)
	const free = (await source.agents())
		.filter((a) => !taken.has(a.pubkey))
		.sort((a, b) => a.name.localeCompare(b.name))
	let compared = 0
	const candidates: BuzzSyncState['candidates'] = []
	for (const a of free) {
		const record = { name: cur.name, avatarSha256: cur.avatar_sha256 }
		let match = matchHint(record, a, null)
		if (match.name && cur.avatar_sha256 && compared < PICTURE_HINTS) {
			compared++
			match = matchHint(record, a, (await source.avatar(a.pubkey))?.sha256 ?? null)
		}
		candidates.push({ pubkey: a.pubkey, name: a.name, picture: a.picture, match })
	}
	// Likely matches first.
	candidates.sort(
		(a, b) =>
			Number(b.match.name) +
			Number(b.match.picture) -
			Number(a.match.name) -
			Number(a.match.picture)
	)
	return { ...base, link: null, candidates }
}

// ---- writing ----

/**
 * Links the record to a Buzz agent. One live link per record; an identity that
 * is live on another record is a 409. Linking writes the `synced` snapshot: the
 * relay profile as it is now, with the hash of the picture the relay has, so a
 * record whose name, About and avatar already match starts in sync and one
 * whose avatar differs starts with the picture out of sync.
 */
export async function linkBuzzAgent(
	hive: string,
	slug: string,
	input: Extract<BuzzLinkAction, { action: 'link' }>,
	signed: NostrEvent,
	source: RelayProfileSource,
	db: AgentDb = historyDb()
): Promise<AgentView> {
	const profile = await relayProfileOf(source, input.pubkey)
	const avatar = profile.picture ? await source.avatar(input.pubkey) : null
	const snapshot = syncedSnapshot(profile, avatar?.sha256 ?? null)
	try {
		await db.transaction(async (tx) => {
			const cur = await lockAgent(tx, hive, slug, input.base_revision)
			if (cur.archived_at) throw new RegistryError('Unarchive this agent before linking it.', 409)
			if (await liveLink(tx, hive, cur.id)) {
				throw new RegistryError(
					'This agent is already linked to a Buzz agent; retire it first.',
					409
				)
			}
			const won = await rows(
				tx,
				sql`
					INSERT INTO agent_platform_links
						(hive, agent_id, platform, external_id, linked_by, synced, synced_at)
					VALUES (${hive}, ${cur.id}::uuid, 'buzz', ${input.pubkey}, ${signed.pubkey},
						${JSON.stringify(snapshot)}::jsonb, now())
					ON CONFLICT (hive, platform, external_id) DO UPDATE
						SET agent_id = EXCLUDED.agent_id, linked_by = EXCLUDED.linked_by,
							linked_at = now(), retired_at = NULL, synced = EXCLUDED.synced,
							synced_at = EXCLUDED.synced_at
						WHERE agent_platform_links.retired_at IS NOT NULL
					RETURNING 1
				`
			)
			if (!won.length) {
				throw new RegistryError('That Buzz agent is already linked to a record.', 409)
			}
			await bumpAndLog(tx, {
				hive,
				cur,
				signed,
				note: input.note,
				change: { link: { platform: 'buzz', external_id: input.pubkey } },
			})
		})
	} catch (err) {
		if (isDbError(err, '23505')) {
			throw new RegistryError('That Buzz agent is already linked to a record.', 409)
		}
		throw err
	}
	return finish(hive, slug, db)
}

/**
 * Retires the record's live Buzz link, e.g. when the agent was re-keyed. The
 * row stays for history; link the new pubkey afterwards.
 */
export async function retireBuzzLink(
	hive: string,
	slug: string,
	input: Extract<BuzzLinkAction, { action: 'retire' }>,
	signed: NostrEvent,
	db: AgentDb = historyDb()
): Promise<AgentView> {
	await db.transaction(async (tx) => {
		const cur = await lockAgent(tx, hive, slug, input.base_revision)
		const gone = await rows<{ external_id: string }>(
			tx,
			sql`
				UPDATE agent_platform_links SET retired_at = now()
				WHERE hive = ${hive} AND agent_id = ${cur.id}::uuid AND platform = 'buzz'
					AND retired_at IS NULL
				RETURNING external_id
			`
		)
		const link = gone[0]
		if (!link) throw notLinked()
		await bumpAndLog(tx, {
			hive,
			cur,
			signed,
			note: input.note,
			change: { unlink: { platform: 'buzz', external_id: link.external_id } },
		})
	})
	return finish(hive, slug, db)
}

/**
 * After the owner copied the record into Buzz Desktop: stores the relay's
 * current profile and the record's current avatar hash as `synced`.
 */
export async function markBuzzSynced(
	hive: string,
	slug: string,
	input: Extract<BuzzLinkAction, { action: 'mark_synced' }>,
	signed: NostrEvent,
	source: RelayProfileSource,
	db: AgentDb = historyDb()
): Promise<AgentView> {
	const peek = await findAgent(db, hive, slug, false)
	if (!peek) throw new RegistryError('No agent has that slug.', 404)
	const link = await liveLink(db, hive, peek.id)
	if (!link) throw notLinked()
	const profile = await relayProfileOf(source, link.external_id)
	await db.transaction(async (tx) => {
		const cur = await lockAgent(tx, hive, slug, input.base_revision)
		// The link may have been retired or replaced while the relay was read.
		const now = await liveLink(tx, hive, cur.id)
		if (!now || now.external_id !== link.external_id) throw notLinked()
		const snapshot = syncedSnapshot(profile, cur.avatar_sha256)
		await tx.execute(sql`
			UPDATE agent_platform_links SET synced = ${JSON.stringify(snapshot)}::jsonb, synced_at = now()
			WHERE hive = ${hive} AND platform = 'buzz' AND external_id = ${link.external_id}
		`)
		await bumpAndLog(tx, {
			hive,
			cur,
			signed,
			note: input.note,
			change: { mark_synced: { platform: 'buzz', external_id: link.external_id } },
		})
	})
	return finish(hive, slug, db)
}

/**
 * Takes name, About and picture (or the chosen ones) from the relay profile
 * into the record, then writes `synced`. The picture goes through the avatar
 * normaliser. It is one signed edit and one revision, applied by
 * applyAgentEdit so the record's own rules (a taken name is a 409) hold.
 */
export async function applyRelayValues(
	hive: string,
	slug: string,
	input: Extract<BuzzLinkAction, { action: 'use_relay' }>,
	signed: NostrEvent,
	source: RelayProfileSource,
	db: AgentDb = historyDb()
): Promise<AgentView> {
	const peek = await findAgent(db, hive, slug, false)
	if (!peek) throw new RegistryError('No agent has that slug.', 404)
	const link = await liveLink(db, hive, peek.id)
	if (!link) throw notLinked()
	const profile = await relayProfileOf(source, link.external_id)
	const take = new Set<DriftField>(input.fields ?? ['name', 'about', 'picture'])
	const avatar =
		take.has('picture') && profile.picture ? await source.avatar(link.external_id) : null
	if (take.has('picture') && profile.picture && !avatar) {
		throw new RegistryError('Could not read the relay picture; try again.', 502)
	}
	const set: Record<string, unknown> = {}
	if (take.has('name') && profile.name) set['name'] = profile.name
	if (take.has('about')) set['about'] = profile.about || null
	if (take.has('picture')) set['avatar_sha256'] = avatar?.sha256 ?? null
	const patch = AgentPatchSchema.parse({
		base_revision: input.base_revision,
		note: input.note ?? 'use relay values',
		set,
	})
	await db.transaction(async (tx) => {
		// applyAgentEdit opens its own transaction; hand it this one.
		const inner: AgentDb = { execute: (q) => tx.execute(q), transaction: (run) => run(tx) }
		if (avatar) await storeAvatar(hive, avatar, tx)
		const now = await liveLink(tx, hive, peek.id)
		if (!now || now.external_id !== link.external_id) throw notLinked()
		const updated = await applyAgentEdit(hive, slug, patch, signed, inner)
		await tx.execute(sql`
			UPDATE agent_platform_links
			SET synced = ${JSON.stringify(syncedSnapshot(profile, updated.avatarSha256))}::jsonb,
				synced_at = now()
			WHERE hive = ${hive} AND platform = 'buzz' AND external_id = ${link.external_id}
		`)
	})
	return finish(hive, slug, db)
}

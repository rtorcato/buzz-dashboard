// The agent registry's reads and writes (#221), in the history store. Like the
// project registry (project-store.ts): every write is a signed edit that bumps
// `agents.revision` and writes a registry_revisions row with `agent_id` set,
// all in one transaction, against the revision the owner was looking at.
// Records are archived, never deleted. Each function takes the database as its
// last argument so tests can hand it a PGlite one.

import 'server-only'

import { type SQL, sql } from 'drizzle-orm'
import { type AgentIdentityView, type AgentView, avatarPathFor } from './agent-export'
import {
	type AgentLink,
	type AgentPatch,
	type NewAgent,
	pickAgentSlug,
} from './agent-record-schema'
import { historyDb } from './history'
import { RegistryError, STALE_EDIT } from './projects'
import type { NostrEvent } from './relay'

type Queryable = { execute: (query: SQL) => PromiseLike<{ rows: unknown[] }> }

/** What these need from a drizzle database: raw SQL, and transactions of it. */
export type AgentDb = Queryable & {
	transaction<T>(run: (tx: Queryable) => Promise<T>): Promise<T>
}

type AgentRow = {
	id: string
	slug: string
	name: string
	role: string | null
	about: string | null
	persona_line: string | null
	instructions: string | null
	default_model: string | null
	runtime: string | null
	home_channel_id: string | null
	project_id: string | null
	project_slug: string | null
	avatar_sha256: string | null
	revision: number
	archived_at: Date | string | null
	created_at: Date | string
	updated_at: Date | string
}

type LinkRow = {
	agent_id: string
	platform: string
	external_id: string
	linked_at: Date | string
	retired_at: Date | string | null
}

export type AgentRevisionView = {
	eventId: string
	revision: number
	signer: string
	note: string | null
	change: Record<string, unknown>
	at: string
}

/** The editable fields, by column name: what `change` and edits speak in. */
type Fields = {
	name: string
	role: string | null
	about: string | null
	persona_line: string | null
	instructions: string | null
	default_model: string | null
	runtime: string | null
	home_channel_id: string | null
	project_id: string | null
	avatar_sha256: string | null
	archived: boolean
}

const iso = (d: Date | string): string => new Date(d).toISOString()

const rows = async <T>(db: Queryable, query: SQL): Promise<T[]> =>
	(await db.execute(query)).rows as T[]

const SELECT_AGENT = sql`
	SELECT a.id, a.slug, a.name, a.role, a.about, a.persona_line, a.instructions,
		a.default_model, a.runtime, a.home_channel_id, a.project_id, p.slug AS project_slug,
		a.avatar_sha256, a.revision, a.archived_at, a.created_at, a.updated_at
	FROM agents a LEFT JOIN projects p ON p.id = a.project_id
`

const view = (r: AgentRow, links: LinkRow[], withInstructions: boolean): AgentView => ({
	id: r.id,
	slug: r.slug,
	name: r.name,
	role: r.role,
	about: r.about,
	personaLine: r.persona_line,
	instructions: withInstructions ? r.instructions : null,
	defaultModel: r.default_model,
	runtime: r.runtime,
	homeChannelId: r.home_channel_id,
	projectId: r.project_id,
	project: r.project_slug,
	avatarSha256: r.avatar_sha256,
	avatarPath: avatarPathFor(r.avatar_sha256),
	revision: r.revision,
	archivedAt: r.archived_at ? iso(r.archived_at) : null,
	createdAt: iso(r.created_at),
	updatedAt: iso(r.updated_at),
	identities: links
		.filter((l) => l.agent_id === r.id)
		.map(
			(l): AgentIdentityView => ({
				platform: l.platform,
				externalId: l.external_id,
				linkedAt: iso(l.linked_at),
				retiredAt: l.retired_at ? iso(l.retired_at) : null,
			})
		)
		.sort(
			(a, b) =>
				Number(a.retiredAt !== null) - Number(b.retiredAt !== null) ||
				a.platform.localeCompare(b.platform) ||
				a.externalId.localeCompare(b.externalId)
		),
})

const linksFor = (db: Queryable, hive: string, ids: string[]): Promise<LinkRow[]> =>
	ids.length
		? rows<LinkRow>(
				db,
				sql`
					SELECT agent_id, platform, external_id, linked_at, retired_at
					FROM agent_platform_links
					WHERE hive = ${hive} AND agent_id IN (${sql.join(
						ids.map((id) => sql`${id}::uuid`),
						sql`, `
					)})
				`
			)
		: Promise.resolve([])

/**
 * The hive's agents by name, without their instructions. Live ones; with
 * `archived` the archived ones too.
 */
export async function listAgents(
	hive: string,
	{ archived = false }: { archived?: boolean } = {},
	db: AgentDb = historyDb()
): Promise<AgentView[]> {
	const found = await rows<AgentRow>(
		db,
		sql`${SELECT_AGENT} WHERE a.hive = ${hive} ${
			archived ? sql`` : sql`AND a.archived_at IS NULL`
		} ORDER BY lower(a.name), a.slug`
	)
	const links = await linksFor(
		db,
		hive,
		found.map((r) => r.id)
	)
	return found.map((r) => view(r, links, false))
}

/** One agent with its instructions and identities, archived or not; null if none. */
export async function getAgent(
	hive: string,
	slug: string,
	db: AgentDb = historyDb()
): Promise<AgentView | null> {
	const [r] = await rows<AgentRow>(
		db,
		sql`${SELECT_AGENT} WHERE a.hive = ${hive} AND a.slug = ${slug}`
	)
	if (!r) return null
	return view(r, await linksFor(db, hive, [r.id]), true)
}

/** The newest signed edits to one agent, newest first. */
export async function listAgentRevisions(
	hive: string,
	slug: string,
	{ limit = 20 }: { limit?: number } = {},
	db: AgentDb = historyDb()
): Promise<AgentRevisionView[]> {
	const found = await rows<{
		event_id: string
		revision: number
		signer_pubkey: string
		note: string | null
		change: Record<string, unknown>
		created_at: Date | string
	}>(
		db,
		sql`
			SELECT r.event_id, r.revision, r.signer_pubkey, r.note, r.change, r.created_at
			FROM registry_revisions r JOIN agents a ON a.id = r.agent_id
			WHERE r.hive = ${hive} AND a.hive = ${hive} AND a.slug = ${slug}
			ORDER BY r.revision DESC
			LIMIT ${Math.min(Math.max(limit, 1), 200)}
		`
	)
	return found.map((r) => ({
		eventId: r.event_id,
		revision: r.revision,
		signer: r.signer_pubkey,
		note: r.note,
		change: r.change,
		at: iso(r.created_at),
	}))
}

const fieldsOf = (r: AgentRow): Fields => ({
	name: r.name,
	role: r.role,
	about: r.about,
	persona_line: r.persona_line,
	instructions: r.instructions,
	default_model: r.default_model,
	runtime: r.runtime,
	home_channel_id: r.home_channel_id,
	project_id: r.project_id,
	avatar_sha256: r.avatar_sha256,
	archived: r.archived_at !== null,
})

/** The fields that differ, as {before, after}. An avatar is its hash, never bytes. */
function changed(
	before: Fields,
	after: Fields
): { before: Partial<Fields>; after: Partial<Fields> } {
	const b: Record<string, unknown> = {}
	const a: Record<string, unknown> = {}
	for (const k of Object.keys(before) as (keyof Fields)[]) {
		if (before[k] !== after[k]) {
			b[k] = before[k]
			a[k] = after[k]
		}
	}
	return { before: b as Partial<Fields>, after: a as Partial<Fields> }
}

const isDbError = (err: unknown, code: string, constraint?: string): boolean => {
	const e = err as { code?: string; constraint?: string; cause?: unknown }
	if (e?.code === code) return !constraint || e.constraint === constraint
	return e?.cause ? isDbError(e.cause, code, constraint) : false
}

const nameTaken = (name: string) => new RegistryError(`an agent named ${name} already exists`, 409)

/** Turns the database's refusals into the registry's own errors. */
async function guard<T>(name: () => string, run: () => Promise<T>): Promise<T> {
	try {
		return await run()
	} catch (err) {
		if (isDbError(err, '23505', 'agents_hive_live_name_uq')) throw nameTaken(name())
		if (isDbError(err, '23505', 'registry_revisions_pkey')) {
			throw new RegistryError('This change was already saved.', 409)
		}
		if (isDbError(err, '23505', 'agents_hive_slug_uq')) {
			throw new RegistryError('An agent already has that slug.', 409)
		}
		if (isDbError(err, '23505', 'agent_platform_links_live_uq')) {
			throw new RegistryError(
				'This agent already has a live link on that platform; unlink it first.',
				409
			)
		}
		if (isDbError(err, '23505', 'agent_platform_links_pk')) {
			throw new RegistryError('That identity is already linked; unlink it first.', 409)
		}
		if (isDbError(err, '23505')) throw new RegistryError(STALE_EDIT, 409)
		if (isDbError(err, '23503', 'agents_avatar_fk')) {
			throw new RegistryError('unknown avatar: upload it first', 400)
		}
		if (isDbError(err, '23503', 'agents_project_id_projects_id_fk')) {
			throw new RegistryError('unknown project', 400)
		}
		throw err
	}
}

/** Checks the avatar and project a write names exist in this hive. */
async function checkRefs(
	tx: Queryable,
	hive: string,
	f: Pick<Fields, 'avatar_sha256' | 'project_id'>
): Promise<void> {
	if (f.avatar_sha256) {
		const found = await rows(
			tx,
			sql`SELECT 1 FROM agent_avatars WHERE hive = ${hive} AND sha256 = ${f.avatar_sha256}`
		)
		if (!found.length) throw new RegistryError('unknown avatar: upload it first', 400)
	}
	if (f.project_id) {
		const found = await rows(
			tx,
			sql`SELECT 1 FROM projects WHERE hive = ${hive} AND id = ${f.project_id}::uuid`
		)
		if (!found.length) throw new RegistryError('unknown project', 400)
	}
}

async function checkNameFree(
	tx: Queryable,
	hive: string,
	name: string,
	exceptId: string | null
): Promise<void> {
	const clash = await rows(
		tx,
		sql`
			SELECT 1 FROM agents
			WHERE hive = ${hive} AND archived_at IS NULL AND lower(name) = lower(${name})
				AND (${exceptId}::uuid IS NULL OR id <> ${exceptId}::uuid)
		`
	)
	if (clash.length) throw nameTaken(name)
}

const logRevision = (
	tx: Queryable,
	e: {
		hive: string
		agentId: string
		revision: number
		signed: NostrEvent
		note: string | undefined
		change: Record<string, unknown>
	}
) =>
	tx.execute(sql`
		INSERT INTO registry_revisions
			(event_id, hive, agent_id, revision, signer_pubkey, note, change, signed_event)
		VALUES (${e.signed.id}, ${e.hive}, ${e.agentId}::uuid, ${e.revision}, ${e.signed.pubkey},
			${e.note ?? null}, ${JSON.stringify(e.change)}::jsonb, ${JSON.stringify(e.signed)}::jsonb)
	`)

/**
 * Inserts an agent at revision 1 with its log row, inside the caller's
 * transaction (which holds the create lock). The slug comes from the name,
 * with -2, -3 on a collision.
 */
async function insertAgent(
	tx: Queryable,
	hive: string,
	set: NewAgent['set'],
	signed: NostrEvent,
	note: string | undefined,
	/** Extra keys for the log row's `change`, e.g. the link made with the record. */
	also: Record<string, unknown> = {}
): Promise<{ id: string; slug: string }> {
	const f: Fields = {
		name: set.name,
		role: set.role ?? null,
		about: set.about ?? null,
		persona_line: set.persona_line ?? null,
		instructions: set.instructions ?? null,
		default_model: set.default_model ?? null,
		runtime: set.runtime ?? null,
		home_channel_id: set.home_channel_id ?? null,
		project_id: set.project_id ?? null,
		avatar_sha256: set.avatar_sha256 ?? null,
		archived: false,
	}
	await checkNameFree(tx, hive, f.name, null)
	await checkRefs(tx, hive, f)
	const taken = new Set(
		(await rows<{ slug: string }>(tx, sql`SELECT slug FROM agents WHERE hive = ${hive}`)).map(
			(r) => r.slug
		)
	)
	const slug = pickAgentSlug(f.name, taken)
	const [made] = await rows<{ id: string }>(
		tx,
		sql`
			INSERT INTO agents (hive, slug, name, role, about, persona_line, instructions,
				default_model, runtime, home_channel_id, project_id, avatar_sha256, revision)
			VALUES (${hive}, ${slug}, ${f.name}, ${f.role}, ${f.about}, ${f.persona_line},
				${f.instructions}, ${f.default_model}, ${f.runtime}, ${f.home_channel_id},
				${f.project_id}::uuid, ${f.avatar_sha256}, 1)
			RETURNING id
		`
	)
	// An insert returns the row it wrote.
	if (!made) throw new Error('The agent was not saved.')
	await logRevision(tx, {
		hive,
		agentId: made.id,
		revision: 1,
		signed,
		note,
		change: { before: null, after: { slug, ...f }, ...also },
	})
	return { id: made.id, slug }
}

const createLock = (tx: Queryable, hive: string) =>
	// Two creates with one name must not both pick the same free slug.
	tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent-create:${hive}`}))`)

/**
 * Creates an agent from a signed event, at revision 1 with its log row (as a
 * project is). The slug comes from the name, with -2, -3 on a collision.
 */
export async function createAgent(
	hive: string,
	input: NewAgent,
	signed: NostrEvent,
	db: AgentDb = historyDb()
): Promise<AgentView> {
	const set = input.set
	const slug = await guard(
		() => set.name,
		() =>
			db.transaction(async (tx) => {
				await createLock(tx, hive)
				return (await insertAgent(tx, hive, set, signed, input.note)).slug
			})
	)
	const out = await getAgent(hive, slug, db)
	if (!out) throw new RegistryError('No agent has that slug.', 404)
	return out
}

/**
 * Applies one signed edit to an agent: locks it, checks the base revision,
 * writes the fields (archived_at for `archived`), bumps the revision and logs
 * the change, all in one transaction.
 */
export async function applyAgentEdit(
	hive: string,
	slug: string,
	patch: AgentPatch,
	signed: NostrEvent,
	db: AgentDb = historyDb()
): Promise<AgentView> {
	let name = patch.set.name ?? slug
	await guard(
		() => name,
		() =>
			db.transaction(async (tx) => {
				const [cur] = await rows<AgentRow>(
					tx,
					sql`${SELECT_AGENT} WHERE a.hive = ${hive} AND a.slug = ${slug} FOR UPDATE OF a`
				)
				if (!cur) throw new RegistryError('No agent has that slug.', 404)
				if (cur.revision !== patch.base_revision) throw new RegistryError(STALE_EDIT, 409)
				const before = fieldsOf(cur)
				const next: Fields = { ...before, ...patch.set }
				name = next.name
				if (!next.archived) await checkNameFree(tx, hive, next.name, cur.id)
				await checkRefs(tx, hive, {
					avatar_sha256: patch.set.avatar_sha256 === undefined ? null : next.avatar_sha256,
					project_id: patch.set.project_id === undefined ? null : next.project_id,
				})
				const revision = cur.revision + 1
				await tx.execute(sql`
					UPDATE agents SET
						name = ${next.name}, role = ${next.role}, about = ${next.about},
						persona_line = ${next.persona_line}, instructions = ${next.instructions},
						default_model = ${next.default_model}, runtime = ${next.runtime},
						home_channel_id = ${next.home_channel_id}, project_id = ${next.project_id}::uuid,
						avatar_sha256 = ${next.avatar_sha256},
						archived_at = ${next.archived ? sql`coalesce(archived_at, now())` : sql`NULL`},
						revision = ${revision}, updated_at = now()
					WHERE id = ${cur.id}::uuid
				`)
				await logRevision(tx, {
					hive,
					agentId: cur.id,
					revision,
					signed,
					note: patch.note,
					change: changed(before, next),
				})
			})
	)
	const out = await getAgent(hive, slug, db)
	if (!out) throw new RegistryError('No agent has that slug.', 404)
	return out
}

/**
 * Links an outside agent to a Buzz agent, or unlinks it (#207). The Buzz agent
 * is named by pubkey; its record is found by its live `buzz` link, or created
 * (named `input.name`) when the pubkey exists only on the relay. One
 * transaction: lock the record, check `base_revision`, write the link, bump the
 * revision and log `{link|unlink: {platform, external_id}}`. An outside agent
 * that already has a live link is a 409, never silently moved.
 */
export async function applyAgentLink(
	hive: string,
	input: AgentLink,
	signed: NostrEvent,
	db: AgentDb = historyDb()
): Promise<AgentView> {
	const slug = await guard(
		() => input.name ?? input.buzz_pubkey,
		() =>
			db.transaction(async (tx) => {
				const find = () =>
					rows<{ agent_id: string }>(
						tx,
						sql`
							SELECT agent_id FROM agent_platform_links
							WHERE hive = ${hive} AND platform = 'buzz'
								AND external_id = ${input.buzz_pubkey} AND retired_at IS NULL
						`
					)
				let [found] = await find()
				let created: { id: string; slug: string } | null = null
				if (!found) {
					if (input.action === 'unlink') throw new RegistryError('No agent has that pubkey.', 404)
					if (!input.name) {
						throw new RegistryError('name is needed for an agent that has no record yet', 400)
					}
					if (input.base_revision !== 0) {
						throw new RegistryError('That agent has no record yet; send base_revision 0.', 409)
					}
					await createLock(tx, hive)
					// Another link may have made the record while this waited for the lock.
					;[found] = await find()
					if (!found) {
						// One signed event is one log row, so the link rides on the create row.
						created = await insertAgent(tx, hive, { name: input.name }, signed, input.note, {
							[input.action]: { platform: input.platform, external_id: input.external_id },
						})
						await tx.execute(sql`
							INSERT INTO agent_platform_links (hive, agent_id, platform, external_id, linked_by)
							VALUES (${hive}, ${created.id}::uuid, 'buzz', ${input.buzz_pubkey}, ${signed.pubkey})
							ON CONFLICT (hive, platform, external_id) DO UPDATE
								SET agent_id = EXCLUDED.agent_id, linked_by = EXCLUDED.linked_by,
									linked_at = now(), retired_at = NULL, synced = NULL, synced_at = NULL
								WHERE agent_platform_links.retired_at IS NOT NULL
						`)
					}
				}
				const agentId = found?.agent_id ?? created?.id
				if (!agentId) throw new Error('The agent was not found.')
				const [cur] = await rows<AgentRow>(
					tx,
					sql`${SELECT_AGENT} WHERE a.hive = ${hive} AND a.id = ${agentId}::uuid FOR UPDATE OF a`
				)
				if (!cur) throw new RegistryError('No agent has that pubkey.', 404)
				if (!created && cur.revision !== input.base_revision) {
					throw new RegistryError(STALE_EDIT, 409)
				}
				const target = { platform: input.platform, external_id: input.external_id }
				if (input.action === 'link') {
					const [won] = await rows<{ agent_id: string }>(
						tx,
						sql`
							INSERT INTO agent_platform_links (hive, agent_id, platform, external_id, linked_by)
							VALUES (${hive}, ${agentId}::uuid, ${input.platform}, ${input.external_id}, ${signed.pubkey})
							ON CONFLICT (hive, platform, external_id) DO UPDATE
								SET agent_id = EXCLUDED.agent_id, linked_by = EXCLUDED.linked_by,
									linked_at = now(), retired_at = NULL, synced = NULL, synced_at = NULL
								WHERE agent_platform_links.retired_at IS NOT NULL
							RETURNING agent_id
						`
					)
					if (!won) {
						throw new RegistryError(
							`${input.platform}/${input.external_id} is already linked; unlink it first`,
							409
						)
					}
				} else {
					const gone = await rows(
						tx,
						sql`
							UPDATE agent_platform_links SET retired_at = now()
							WHERE hive = ${hive} AND agent_id = ${agentId}::uuid AND platform = ${input.platform}
								AND external_id = ${input.external_id} AND retired_at IS NULL
							RETURNING 1
						`
					)
					if (!gone.length) throw new RegistryError('That outside agent is not linked here.', 404)
				}
				// A new record carries its link in the create row, at revision 1.
				if (!created) {
					const revision = cur.revision + 1
					await tx.execute(
						sql`UPDATE agents SET revision = ${revision}, updated_at = now() WHERE id = ${agentId}::uuid`
					)
					await logRevision(tx, {
						hive,
						agentId,
						revision,
						signed,
						note: input.note,
						change: { [input.action]: target },
					})
				}
				return cur.slug
			})
	)
	const out = await getAgent(hive, slug, db)
	if (!out) throw new RegistryError('No agent has that slug.', 404)
	return out
}

/**
 * The events of the outside agents linked to a record (#207): the read join,
 * newest first. Buzz's own identity is not an outside platform and is skipped.
 */
export async function linkedOutsideEvents(
	hive: string,
	agentId: string,
	{ limit = 50 }: { limit?: number } = {},
	db: AgentDb = historyDb()
): Promise<Record<string, unknown>[]> {
	return rows<Record<string, unknown>>(
		db,
		sql`
			SELECT e.* FROM agent_platform_links l
			JOIN events e ON e.hive = l.hive AND e.source = 'ingest'
				AND e.platform = l.platform AND e.agent_id = l.external_id
			WHERE l.hive = ${hive} AND l.agent_id = ${agentId}::uuid
				AND l.retired_at IS NULL AND l.platform <> 'buzz'
			ORDER BY e.at DESC
			LIMIT ${Math.min(Math.max(limit, 1), 200)}
		`
	)
}

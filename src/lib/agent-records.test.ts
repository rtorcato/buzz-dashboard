import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentPatchSchema, NewAgentSchema, pickAgentSlug } from './agent-record-schema'
import type { NostrEvent } from './relay'

vi.mock('server-only', () => ({}))
vi.mock('./history', () => ({ historyDb: () => undefined }))

const { applyAgentEdit, createAgent, getAgent, listAgentRevisions, listAgents } = await import(
	'./agent-records'
)
const { exportJson, exportMarkdown, EXPORT_FIELDS, toExport } = await import('./agent-export')
const { RegistryError } = await import('./projects')

let pg: PGlite
let db: ReturnType<typeof drizzle>
let n = 0
const SIGNER = 'a'.repeat(64)
const AVATAR = 'b'.repeat(64)

const event = (): NostrEvent => {
	n++
	return {
		id: createHash('sha256').update(`event-${n}`).digest('hex'),
		pubkey: SIGNER,
		created_at: 1,
		kind: 27235,
		tags: [],
		content: '',
		sig: 'c'.repeat(128),
	}
}

const create = (name: string, extra: Record<string, unknown> = {}, hive = 'acme') =>
	createAgent(hive, NewAgentSchema.parse({ set: { name, ...extra } }), event(), db)

const edit = (
	slug: string,
	base: number,
	set: Record<string, unknown>,
	note?: string,
	hive = 'acme'
) =>
	applyAgentEdit(
		hive,
		slug,
		AgentPatchSchema.parse({ base_revision: base, set, note }),
		event(),
		db
	)

const rejects = async (p: Promise<unknown>, status: number, message: RegExp) => {
	const err = await p.then(
		() => null,
		(e: unknown) => e
	)
	expect(err).toBeInstanceOf(RegistryError)
	expect((err as InstanceType<typeof RegistryError>).status).toBe(status)
	expect((err as Error).message).toMatch(message)
}

const revisionRows = async (slug: string) =>
	(
		await pg.query<{
			revision: number
			change: { before: Record<string, unknown> | null; after: Record<string, unknown> }
			project_id: string | null
			channel_id: string | null
			note: string | null
		}>(
			`SELECT r.revision, r.change, r.project_id, r.channel_id, r.note
			 FROM registry_revisions r JOIN agents a ON a.id = r.agent_id
			 WHERE a.slug = '${slug}' ORDER BY r.revision`
		)
	).rows

beforeAll(async () => {
	pg = new PGlite()
	db = drizzle(pg)
	await migrate(db, { migrationsFolder: `${process.cwd()}/drizzle` })
	await pg.exec(`
		INSERT INTO communities (id, label, relay_url) VALUES
			('acme', 'Acme', 'wss://acme.example/'), ('hobby', 'Hobby', 'wss://hobby.example/');
		INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height)
			VALUES ('acme', '${AVATAR}', '\\x00', 1, 512, 512);
	`)
}, 60_000)

afterAll(async () => {
	await pg.close()
})

beforeEach(async () => {
	await pg.exec('DELETE FROM registry_revisions WHERE agent_id IS NOT NULL; DELETE FROM agents;')
})

describe('pickAgentSlug', () => {
	it('derives a slug from the name and suffixes a collision', () => {
		expect(pickAgentSlug('Alpha Trion', new Set())).toBe('alpha-trion')
		expect(pickAgentSlug('  Ünï Bot!! ', new Set())).toBe('n-bot')
		expect(pickAgentSlug('Gale', new Set(['gale']))).toBe('gale-2')
		expect(pickAgentSlug('Gale', new Set(['gale', 'gale-2']))).toBe('gale-3')
		expect(pickAgentSlug('!!!', new Set())).toBe('agent')
	})

	it('reserves the avatars route', () => {
		expect(pickAgentSlug('Avatars', new Set())).toBe('avatars-2')
	})

	it('keeps a suffixed slug within 63 characters', () => {
		const slug = pickAgentSlug('x'.repeat(100), new Set(['x'.repeat(63)]))
		expect(slug).toBe(`${'x'.repeat(61)}-2`)
		expect(slug.length).toBe(63)
	})
})

describe('createAgent (#221)', () => {
	it('derives the slug, starts at revision 1 and logs it with agent_id alone', async () => {
		const a = await create('Alpha Trion', { role: 'Elder', avatar_sha256: AVATAR })
		expect(a).toMatchObject({
			slug: 'alpha-trion',
			name: 'Alpha Trion',
			role: 'Elder',
			revision: 1,
			archivedAt: null,
			avatarPath: `/api/agents/avatars/${AVATAR}.png`,
			identities: [],
		})
		const log = await revisionRows('alpha-trion')
		expect(log).toHaveLength(1)
		expect(log[0]).toMatchObject({ revision: 1, project_id: null, channel_id: null })
		expect(log[0]?.change.before).toBeNull()
		expect(log[0]?.change.after).toMatchObject({ slug: 'alpha-trion', avatar_sha256: AVATAR })
	})

	it('appends -2, -3 when slugs collide, archived agents included', async () => {
		await create('Gale')
		const second = await create('Gale.')
		expect(second.slug).toBe('gale-2')
		await edit('gale', 1, { archived: true })
		await edit('gale-2', 1, { archived: true })
		expect((await create('gale')).slug).toBe('gale-3')
	})

	it('never creates the reserved avatars slug', async () => {
		expect((await create('Avatars')).slug).toBe('avatars-2')
	})

	it('answers 409 for a live name in another case, and allows it once archived', async () => {
		await create('Gale')
		await rejects(create('gale'), 409, /an agent named gale already exists/)
		await edit('gale', 1, { archived: true })
		expect((await create('GALE')).slug).toBe('gale-2')
	})

	it('allows the same name in another hive', async () => {
		await create('Gale')
		expect((await create('Gale', {}, 'hobby')).slug).toBe('gale')
	})

	it('rejects an avatar that is not stored for the hive', async () => {
		await rejects(create('Gale', { avatar_sha256: 'd'.repeat(64) }), 400, /unknown avatar/)
		await rejects(create('Gale', { avatar_sha256: AVATAR }, 'hobby'), 400, /unknown avatar/)
		expect(await listAgents('acme', { archived: true }, db)).toHaveLength(0)
	})

	it('rejects a project that is not in the hive', async () => {
		await rejects(
			create('Gale', { project_id: '11111111-1111-4111-8111-111111111111' }),
			400,
			/unknown project/
		)
	})

	it('replays of one signed event are a 409', async () => {
		const e = event()
		const input = NewAgentSchema.parse({ set: { name: 'One' } })
		await createAgent('acme', input, e, db)
		await rejects(
			createAgent('acme', NewAgentSchema.parse({ set: { name: 'Two' } }), e, db),
			409,
			/already saved/
		)
	})
})

describe('applyAgentEdit (#221)', () => {
	it('bumps the revision and logs {before, after} of what changed', async () => {
		await create('Gale', { role: 'Scout', runtime: 'goose' })
		const a = await edit(
			'gale',
			1,
			{ role: 'Lead', avatar_sha256: AVATAR, about: 'Fast.' },
			'promote'
		)
		expect(a).toMatchObject({ revision: 2, role: 'Lead', about: 'Fast.', avatarSha256: AVATAR })
		const log = await revisionRows('gale')
		expect(log.map((r) => r.revision)).toEqual([1, 2])
		expect(log[1]).toMatchObject({ note: 'promote', project_id: null, channel_id: null })
		expect(log[1]?.change).toEqual({
			before: { role: 'Scout', about: null, avatar_sha256: null },
			after: { role: 'Lead', about: 'Fast.', avatar_sha256: AVATAR },
		})
		const revs = await listAgentRevisions('acme', 'gale', {}, db)
		expect(revs.map((r) => r.revision)).toEqual([2, 1])
	})

	it('can clear a field with null', async () => {
		await create('Gale', { role: 'Scout' })
		expect((await edit('gale', 1, { role: null })).role).toBeNull()
	})

	it('rejects a stale base revision and changes nothing', async () => {
		await create('Gale', { role: 'Scout' })
		await edit('gale', 1, { role: 'Lead' })
		await rejects(edit('gale', 1, { role: 'Boss' }), 409, /Someone else changed this/)
		expect((await getAgent('acme', 'gale', db))?.role).toBe('Lead')
		expect(await revisionRows('gale')).toHaveLength(2)
	})

	it('lets only one of two concurrent edits at the same revision win', async () => {
		await create('Gale')
		const results = await Promise.allSettled([
			edit('gale', 1, { role: 'A' }),
			edit('gale', 1, { role: 'B' }),
		])
		expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
		expect((await getAgent('acme', 'gale', db))?.revision).toBe(2)
	})

	it('404s an unknown slug', async () => {
		await rejects(edit('nobody', 0, { role: 'x' }), 404, /No agent/)
	})

	it('answers 409 when a rename takes another live agent’s name', async () => {
		await create('Gale')
		await create('Pike')
		await rejects(edit('pike', 1, { name: 'GALE' }), 409, /an agent named GALE already exists/)
		expect((await edit('pike', 1, { name: 'Pike' })).revision).toBe(2)
	})

	it('rejects an unknown avatar and leaves the record alone', async () => {
		await create('Gale')
		await rejects(edit('gale', 1, { avatar_sha256: 'e'.repeat(64) }), 400, /unknown avatar/)
		expect((await getAgent('acme', 'gale', db))?.revision).toBe(1)
	})

	it('archives (never deletes), bumps the revision and logs it', async () => {
		await create('Gale')
		const a = await edit('gale', 1, { archived: true }, 'retired')
		expect(a.archivedAt).not.toBeNull()
		expect(a.revision).toBe(2)
		expect((await revisionRows('gale'))[1]?.change).toEqual({
			before: { archived: false },
			after: { archived: true },
		})
		expect(await listAgents('acme', {}, db)).toHaveLength(0)
		expect((await listAgents('acme', { archived: true }, db)).map((x) => x.slug)).toEqual(['gale'])
	})

	it('unarchives only when the name is free', async () => {
		await create('Gale')
		await edit('gale', 1, { archived: true })
		await create('Gale')
		await rejects(edit('gale', 2, { archived: false }), 409, /already exists/)
		await edit('gale-2', 1, { archived: true })
		expect((await edit('gale', 2, { archived: false })).archivedAt).toBeNull()
	})
})

describe('reads', () => {
	it('lists live agents by name without instructions, with linked identities', async () => {
		const g = await create('Gale', { instructions: 'secret plan' })
		await create('Atlas')
		await pg.exec(`
			INSERT INTO agent_platform_links (hive, agent_id, platform, external_id, linked_by, retired_at)
			VALUES ('acme', '${g.id}', 'buzz', '${'1'.repeat(64)}', '${SIGNER}', NULL),
				('acme', '${g.id}', 'github', 'gale-old', '${SIGNER}', now())
		`)
		const list = await listAgents('acme', {}, db)
		expect(list.map((a) => a.slug)).toEqual(['atlas', 'gale'])
		expect(list.every((a) => a.instructions === null)).toBe(true)
		expect(list[1]?.identities.map((i) => [i.platform, i.retiredAt === null])).toEqual([
			['buzz', true],
			['github', false],
		])
		expect((await getAgent('acme', 'gale', db))?.instructions).toBe('secret plan')
		expect(await getAgent('hobby', 'gale', db)).toBeNull()
	})
})

describe('limits (zod, matching the table CHECKs)', () => {
	const bad = (set: Record<string, unknown>) => NewAgentSchema.safeParse({ set }).success
	const ok = (set: Record<string, unknown>) => bad({ name: 'Gale', ...set })

	it('enforces each field’s limit at the edge', () => {
		expect(bad({ name: '' })).toBe(false)
		expect(bad({ name: '   ' })).toBe(false)
		expect(bad({ name: 'x'.repeat(64) })).toBe(true)
		expect(bad({ name: 'x'.repeat(65) })).toBe(false)
		expect(ok({ role: 'x'.repeat(120) })).toBe(true)
		expect(ok({ role: 'x'.repeat(121) })).toBe(false)
		expect(ok({ about: 'x'.repeat(4000) })).toBe(true)
		expect(ok({ about: 'x'.repeat(4001) })).toBe(false)
		expect(ok({ persona_line: 'x'.repeat(201) })).toBe(false)
		expect(ok({ instructions: 'x'.repeat(32000) })).toBe(true)
		expect(ok({ instructions: 'x'.repeat(32001) })).toBe(false)
		expect(ok({ default_model: 'x'.repeat(129) })).toBe(false)
		expect(ok({ home_channel_id: 'x'.repeat(129) })).toBe(false)
		expect(ok({ runtime: 'goose-2' })).toBe(true)
		expect(ok({ runtime: 'Goose' })).toBe(false)
		expect(ok({ runtime: '-goose' })).toBe(false)
		expect(ok({ runtime: 'x'.repeat(33) })).toBe(false)
		expect(ok({ avatar_sha256: 'A'.repeat(64) })).toBe(false)
		expect(ok({ avatar_sha256: 'a'.repeat(63) })).toBe(false)
		expect(ok({ project_id: 'nope' })).toBe(false)
		expect(ok({ slug: 'chosen' })).toBe(false)
		expect(AgentPatchSchema.safeParse({ base_revision: -1, set: {} }).success).toBe(false)
		expect(AgentPatchSchema.safeParse({ base_revision: 0, set: { extra: 1 } }).success).toBe(false)
	})
})

describe('export (#221)', () => {
	it('has exactly the allowlisted keys and no secret-like fields', async () => {
		const g = await create('Gale', {
			role: 'Scout',
			instructions: 'Go fast.\n\nCheck twice.',
			avatar_sha256: AVATAR,
		})
		await pg.exec(`
			INSERT INTO agent_platform_links (hive, agent_id, platform, external_id, linked_by, retired_at)
			VALUES ('acme', '${g.id}', 'buzz', '${'1'.repeat(64)}', '${SIGNER}', NULL),
				('acme', '${g.id}', 'github', 'gale-old', '${SIGNER}', now())
		`)
		const a = await getAgent('acme', 'gale', db)
		if (!a) throw new Error('missing')
		const json = toExport(a)
		expect(Object.keys(json).sort()).toEqual([...EXPORT_FIELDS].sort())
		expect(json.identities).toEqual([{ platform: 'buzz', external_id: '1'.repeat(64) }])
		expect(json.avatar_path).toBe(`/api/agents/avatars/${AVATAR}.png`)
		const text = exportJson(a) + exportMarkdown(a)
		expect(text).not.toMatch(
			/token|secret|password|credential|private|api_key|nsec|signer|linked_by/i
		)
		expect(JSON.parse(exportJson(a))).toEqual(json)
		// No internal ids or the retired identity.
		expect(text).not.toContain(a.id)
		expect(text).not.toContain('gale-old')
	})

	it('puts the instructions in the Markdown', async () => {
		await create('Gale', {
			instructions: 'Go fast.\n\nCheck twice.',
			persona_line: 'Fast.',
			about: 'Hi.',
		})
		const a = await getAgent('acme', 'gale', db)
		if (!a) throw new Error('missing')
		const md = exportMarkdown(a)
		expect(md).toContain('# Gale')
		expect(md).toContain('## Instructions\n\nGo fast.\n\nCheck twice.')
		expect(md).toContain('## About\n\nHi.')
		expect(md).toContain('> Fast.')
	})
})

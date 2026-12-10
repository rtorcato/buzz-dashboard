import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NewAgentSchema } from './agent-record-schema'
import type { RelayAgent, RelayProfileSource } from './agent-relay-source'
import type { NostrEvent } from './relay'

vi.mock('server-only', () => ({}))
vi.mock('./history', () => ({ historyDb: () => undefined }))

const { applyImport, previewImport, batchEventId, ImportBodySchema } = await import(
	'./agent-import'
)
const { createAgent, getAgent } = await import('./agent-records')

let pg: PGlite
let db: ReturnType<typeof drizzle>
let n = 0
const SIGNER = 'a'.repeat(64)
const key = (c: string) => c.repeat(64)
const PIC = 'https://relay.example/media/p.png'

const event = (): NostrEvent => {
	n++
	return {
		id: createHash('sha256').update(`import-${n}`).digest('hex'),
		pubkey: SIGNER,
		created_at: 1,
		kind: 27235,
		tags: [],
		content: '',
		sig: 'c'.repeat(128),
	}
}

const avatarOf = (seed: string) => {
	const bytes = Buffer.from(`png-${seed}`)
	return {
		bytes,
		sha256: createHash('sha256').update(bytes).digest('hex'),
		width: 512 as const,
		height: 512 as const,
	}
}

function fakeRelay(list: RelayAgent[], avatars: Record<string, string> = {}) {
	const profiles = new Map(list.map((a) => [a.pubkey, a]))
	const source: RelayProfileSource = {
		agents: async () => [...profiles.values()],
		profile: async (k) => profiles.get(k) ?? null,
		avatar: async (k) => (avatars[k] ? avatarOf(avatars[k]) : null),
	}
	return { profiles, avatars, source }
}

const mk = (c: string, name: string, about = '', picture: string | null = null): RelayAgent => ({
	pubkey: key(c),
	name,
	about,
	picture,
})

const run = (src: RelayProfileSource, body: Record<string, unknown> = {}, batch = event()) =>
	applyImport('acme', ImportBodySchema.parse(body), batch, src, db)

const statuses = async (src: RelayProfileSource) =>
	Object.fromEntries((await previewImport('acme', src, db)).map((i) => [i.name, i.status]))

beforeAll(async () => {
	pg = new PGlite()
	db = drizzle(pg)
	await migrate(db, { migrationsFolder: `${process.cwd()}/drizzle` })
	await pg.exec(
		`INSERT INTO communities (id, label, relay_url) VALUES ('acme', 'Acme', 'wss://acme.example/')`
	)
}, 60_000)

afterAll(async () => {
	await pg.close()
})

describe('import', () => {
	it('first run imports every agent; the second finds all up to date', async () => {
		const r = fakeRelay(
			[mk('1', 'Prime', 'Lead', PIC), mk('2', 'Jazz', 'Reviews'), mk('3', 'Ratchet')],
			{ [key('1')]: 'prime-img' }
		)
		expect(await statuses(r.source)).toEqual({ Prime: 'new', Jazz: 'new', Ratchet: 'new' })
		const first = await run(r.source, { note: 'first import' })
		expect(first.results.map((x) => x.outcome)).toEqual(['created', 'created', 'created'])
		const prime = await getAgent('acme', 'prime', db)
		expect(prime?.about).toBe('Lead')
		expect(prime?.avatarSha256).toBe(avatarOf('prime-img').sha256)
		expect(prime?.identities).toMatchObject([{ platform: 'buzz', externalId: key('1') }])
		expect(await statuses(r.source)).toEqual({
			Prime: 'up_to_date',
			Jazz: 'up_to_date',
			Ratchet: 'up_to_date',
		})
		const second = await run(r.source)
		expect(second.results.map((x) => x.outcome)).toEqual(['up_to_date', 'up_to_date', 'up_to_date'])
		const log = await pg.query<{ note: string; event_id: string; signed_event: { id: string } }>(
			`SELECT r.note, r.event_id, r.signed_event FROM registry_revisions r
			 JOIN agents a ON a.id = r.agent_id WHERE a.slug = 'prime'`
		)
		expect(log.rows).toHaveLength(1)
		expect(log.rows[0]?.note).toBe('first import')
		// The row keeps the real batch event; its key is derived per agent.
		expect(log.rows[0]?.event_id).toBe(
			batchEventId(log.rows[0]?.signed_event as NostrEvent, prime?.id ?? '')
		)
	})

	it('a changed About shows Differs and updates the record, one row each', async () => {
		const r = fakeRelay([mk('4', 'Wheeljack', 'QA')])
		await run(r.source)
		r.profiles.set(key('4'), mk('4', 'Wheeljack', 'QA and release checks'))
		const preview = await previewImport('acme', r.source, db)
		expect(preview[0]).toMatchObject({ status: 'differs', slug: 'wheeljack' })
		expect(preview[0]?.diff.map((d) => d.field)).toEqual(['about'])
		const out = await run(r.source)
		expect(out.results[0]).toMatchObject({ outcome: 'updated', slug: 'wheeljack' })
		const rec = await getAgent('acme', 'wheeljack', db)
		expect(rec?.about).toBe('QA and release checks')
		expect(rec?.revision).toBe(2)
		expect((await run(r.source)).results[0]?.outcome).toBe('up_to_date')
		const log = await pg.query(
			`SELECT 1 FROM registry_revisions r JOIN agents a ON a.id = r.agent_id WHERE a.slug = 'wheeljack'`
		)
		expect(log.rows).toHaveLength(2)
	})

	it('reports a name collision with an unlinked record and skips it, never merging', async () => {
		await createAgent('acme', NewAgentSchema.parse({ set: { name: 'Soundwave' } }), event(), db)
		const r = fakeRelay([mk('5', 'soundwave', 'Comms')])
		expect(await statuses(r.source)).toEqual({ soundwave: 'collision' })
		const out = await run(r.source)
		expect(out.results[0]).toMatchObject({ outcome: 'skipped' })
		expect(out.results[0]?.reason).toMatch(/already exists/)
		const rec = await getAgent('acme', 'soundwave', db)
		expect(rec?.identities).toEqual([])
		expect(rec?.about).toBeNull()
	})

	it('two relay agents with one name: the first imports, the second collides', async () => {
		const r = fakeRelay([mk('6', 'Twin'), mk('7', 'Twin')])
		const out = await run(r.source)
		expect(out.results.map((x) => x.outcome).sort()).toEqual(['created', 'skipped'])
	})

	it('only imports the chosen pubkeys', async () => {
		const r = fakeRelay([mk('8', 'Pick Me'), mk('9', 'Not Me')])
		const out = await run(r.source, { pubkeys: [key('8')] })
		expect(out.results.map((x) => x.name)).toEqual(['Pick Me'])
		expect(await getAgent('acme', 'not-me', db)).toBeNull()
	})

	it('skips an agent whose picture cannot be read, and a retry imports it', async () => {
		const r = fakeRelay([mk('a', 'Blurry', '', PIC), mk('b', 'Fine')])
		const out = await run(r.source)
		expect(out.results.find((x) => x.name === 'Blurry')).toMatchObject({ outcome: 'skipped' })
		expect(out.results.find((x) => x.name === 'Fine')?.outcome).toBe('created')
		r.avatars[key('a')] = 'now-readable'
		expect((await run(r.source)).results.find((x) => x.name === 'Blurry')?.outcome).toBe('created')
	})

	it('holds back an agent whose record is archived, and rejects a bad profile', async () => {
		const r = fakeRelay([mk('c', 'Old Timer'), mk('d', 'x'.repeat(70))])
		await run(r.source, { pubkeys: [key('c')] })
		await pg.query(`UPDATE agents SET archived_at = now() WHERE slug = 'old-timer'`)
		expect((await statuses(r.source))['Old Timer']).toBe('archived')
		const out = await run(r.source)
		expect(out.results.find((x) => x.name === 'Old Timer')).toMatchObject({ outcome: 'skipped' })
		expect(out.results.find((x) => x.name.startsWith('xxx'))?.reason).toMatch(/64 characters/)
	})

	it('a replay of the same batch event writes nothing, even after relay drift', async () => {
		const r = fakeRelay([mk('e', 'Replay')])
		const batch = event()
		await run(r.source, {}, batch)
		r.profiles.set(key('e'), mk('e', 'Replay', 'changed'))
		const again = await run(r.source, {}, batch)
		expect(again.results[0]).toMatchObject({ outcome: 'skipped' })
		expect(again.results[0]?.reason).toMatch(/already saved/)
		const rec = await getAgent('acme', 'replay', db)
		expect(rec?.about).toBeNull()
		expect(rec?.revision).toBe(1)
		const rows = await pg.query(
			`SELECT 1 FROM registry_revisions r JOIN agents a ON a.id = r.agent_id WHERE a.slug = 'replay'`
		)
		expect(rows.rows).toHaveLength(1)
	})
})

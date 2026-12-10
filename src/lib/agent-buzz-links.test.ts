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

const { createAgent } = await import('./agent-records')
const { getBuzzSync, linkBuzzAgent, markBuzzSynced, retireBuzzLink, applyRelayValues } =
	await import('./agent-buzz-links')
const { RegistryError } = await import('./projects')

let pg: PGlite
let db: ReturnType<typeof drizzle>
let n = 0
const SIGNER = 'a'.repeat(64)
const K1 = '1'.repeat(64)
const K2 = '2'.repeat(64)
const K3 = '3'.repeat(64)
const PIC = 'https://relay.example/media/p.png'

const event = (): NostrEvent => {
	n++
	return {
		id: createHash('sha256').update(`ev-${n}`).digest('hex'),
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

/** A fake relay: profiles by pubkey, and the avatar each one's picture holds. */
function fakeRelay(profiles: Record<string, RelayAgent>, avatars: Record<string, string> = {}) {
	const source: RelayProfileSource = {
		agents: async () => Object.values(profiles),
		profile: async (k) => profiles[k] ?? null,
		avatar: async (k) => (avatars[k] ? avatarOf(avatars[k]) : null),
	}
	return { profiles, avatars, source }
}

const mk = (
	pubkey: string,
	name: string,
	about = '',
	picture: string | null = null
): RelayAgent => ({
	pubkey,
	name,
	about,
	picture,
})

const create = (name: string, extra: Record<string, unknown> = {}) =>
	createAgent('acme', NewAgentSchema.parse({ set: { name, ...extra } }), event(), db)

const rejects = async (p: Promise<unknown>, status: number, message: RegExp) => {
	const err = await p.then(
		() => null,
		(e: unknown) => e
	)
	expect(err).toBeInstanceOf(RegistryError)
	expect((err as InstanceType<typeof RegistryError>).status).toBe(status)
	expect((err as Error).message).toMatch(message)
}

const link = (slug: string, base: number, pubkey: string, src: RelayProfileSource) =>
	linkBuzzAgent('acme', slug, { action: 'link', pubkey, base_revision: base }, event(), src, db)

const sync = (slug: string, src: RelayProfileSource) => getBuzzSync('acme', slug, src, db)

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

describe('linking', () => {
	it('starts a matching agent in sync, with a revision and log row', async () => {
		const r = fakeRelay({ [K1]: mk(K1, 'Prime', 'Lead') })
		const a = await create('Prime', { about: 'Lead' })
		const out = await link(a.slug, a.revision, K1, r.source)
		expect(out.revision).toBe(2)
		expect(out.identities).toMatchObject([{ platform: 'buzz', externalId: K1, retiredAt: null }])
		const s = await sync(a.slug, r.source)
		expect(s.inSync).toBe(true)
		expect(s.drift).toEqual([])
		const log = await pg.query<{ change: unknown }>(
			`SELECT change FROM registry_revisions WHERE revision = 2 AND agent_id = '${a.id}'`
		)
		expect(log.rows[0]?.change).toEqual({ link: { platform: 'buzz', external_id: K1 } })
	})

	it('rejects a second live link on one record, and one pubkey on two records', async () => {
		const r = fakeRelay({ [K2]: mk(K2, 'Jazz'), [K3]: mk(K3, 'Jazz2') })
		const a = await create('Jazz')
		const linked = await link(a.slug, a.revision, K2, r.source)
		await rejects(
			link(a.slug, linked.revision, K3, r.source),
			409,
			/already linked to a Buzz agent/
		)
		const b = await create('Other')
		await rejects(link(b.slug, b.revision, K2, r.source), 409, /already linked to a record/)
	})

	it('refuses a stale revision, an unknown pubkey and an archived record', async () => {
		const r = fakeRelay({ [K3]: mk(K3, 'Ratchet') })
		const a = await create('Ratchet')
		await rejects(link(a.slug, 9, K3, r.source), 409, /changed this/)
		await rejects(link(a.slug, a.revision, '9'.repeat(64), r.source), 404, /not an agent/)
		const { applyAgentEdit } = await import('./agent-records')
		const { AgentPatchSchema } = await import('./agent-record-schema')
		const arch = await applyAgentEdit(
			'acme',
			a.slug,
			AgentPatchSchema.parse({ base_revision: a.revision, set: { archived: true } }),
			event(),
			db
		)
		await rejects(link(a.slug, arch.revision, K3, r.source), 409, /Unarchive/)
	})
})

describe('re-key', () => {
	it('retires the old link and accepts the new key, keeping the old row', async () => {
		const K4 = '4'.repeat(64)
		const K5 = '5'.repeat(64)
		const r = fakeRelay({ [K4]: mk(K4, 'Rekey'), [K5]: mk(K5, 'Rekey') })
		const a = await create('Rekey')
		const l1 = await link(a.slug, a.revision, K4, r.source)
		const retired = await retireBuzzLink(
			'acme',
			a.slug,
			{ action: 'retire', base_revision: l1.revision },
			event(),
			db
		)
		expect(retired.identities.map((i) => [i.externalId, i.retiredAt !== null])).toEqual([
			[K4, true],
		])
		const l2 = await link(a.slug, retired.revision, K5, r.source)
		expect(l2.identities.map((i) => [i.externalId, i.retiredAt === null])).toEqual([
			[K5, true],
			[K4, false],
		])
		await rejects(
			retireBuzzLink('acme', 'nobody', { action: 'retire', base_revision: 1 }, event(), db),
			404,
			/No agent/
		)
	})

	it('revives a retired pubkey linked again', async () => {
		const K6 = '6'.repeat(64)
		const r = fakeRelay({ [K6]: mk(K6, 'Again') })
		const a = await create('Again')
		const l = await link(a.slug, a.revision, K6, r.source)
		const gone = await retireBuzzLink(
			'acme',
			a.slug,
			{ action: 'retire', base_revision: l.revision },
			event(),
			db
		)
		const back = await link(a.slug, gone.revision, K6, r.source)
		expect(back.identities).toHaveLength(1)
		expect(back.identities[0]?.retiredAt).toBeNull()
	})

	it('says so when there is nothing to retire', async () => {
		const a = await create('Unlinked')
		await rejects(
			retireBuzzLink('acme', a.slug, { action: 'retire', base_revision: a.revision }, event(), db),
			409,
			/not linked/
		)
	})
})

describe('drift', () => {
	it('detects name, about and picture separately', async () => {
		const K7 = '7'.repeat(64)
		const r = fakeRelay({ [K7]: mk(K7, 'Drifty', 'same', PIC) }, { [K7]: 'one' })
		const a = await create('Drifty', { about: 'same' })
		// The record has no avatar but the relay has one: picture drifts on link.
		const l = await link(a.slug, a.revision, K7, r.source)
		expect((await sync(a.slug, r.source)).drift.map((d) => d.field)).toEqual(['picture'])
		// Copy to Desktop, then Mark as synced... but only the avatar was the gap.
		r.profiles[K7] = mk(K7, 'Renamed', 'other', PIC)
		const s = await sync(a.slug, r.source)
		expect(s.drift.map((d) => d.field).sort()).toEqual(['about', 'name', 'picture'])
		expect(s.link?.pubkey).toBe(K7)
		void l
	})

	it('flags a relay picture that moved, then clears it on Mark as synced', async () => {
		const K8 = '8'.repeat(64)
		const r = fakeRelay({ [K8]: mk(K8, 'Pic') })
		const a = await create('Pic')
		const l = await link(a.slug, a.revision, K8, r.source)
		expect((await sync(a.slug, r.source)).inSync).toBe(true)
		r.profiles[K8] = mk(K8, 'Pic', '', 'https://relay.example/media/new.png')
		expect((await sync(a.slug, r.source)).drift.map((d) => d.field)).toEqual(['picture'])
		const m = await markBuzzSynced(
			'acme',
			a.slug,
			{ action: 'mark_synced', base_revision: l.revision },
			event(),
			r.source,
			db
		)
		expect(m.revision).toBe(l.revision + 1)
		expect((await sync(a.slug, r.source)).inSync).toBe(true)
	})

	it('mark_synced needs a live link and the current revision', async () => {
		const r = fakeRelay({})
		const a = await create('Lonely')
		await rejects(
			markBuzzSynced(
				'acme',
				a.slug,
				{ action: 'mark_synced', base_revision: a.revision },
				event(),
				r.source,
				db
			),
			409,
			/not linked/
		)
	})

	it('reports a link whose agent left the relay as out of sync, not drift-free', async () => {
		const K9 = '9'.repeat(64)
		const r = fakeRelay({ [K9]: mk(K9, 'Gone') })
		const a = await create('Gone')
		await link(a.slug, a.revision, K9, r.source)
		delete r.profiles[K9]
		const s = await sync(a.slug, r.source)
		expect(s.relay).toBeNull()
		expect(s.inSync).toBe(false)
	})
})

describe('use relay values', () => {
	it('takes name, About and picture from the relay and clears drift', async () => {
		const KA = 'a1'.repeat(32)
		const r = fakeRelay({ [KA]: mk(KA, 'Relay Name', 'Relay about', PIC) }, { [KA]: 'relay-img' })
		const a = await create('Local Name', { about: 'Local about' })
		const l = await link(a.slug, a.revision, KA, r.source)
		expect((await sync(a.slug, r.source)).drift.map((d) => d.field).sort()).toEqual([
			'about',
			'name',
			'picture',
		])
		const out = await applyRelayValues(
			'acme',
			a.slug,
			{ action: 'use_relay', base_revision: l.revision },
			event(),
			r.source,
			db
		)
		expect(out.name).toBe('Relay Name')
		expect(out.about).toBe('Relay about')
		expect(out.avatarSha256).toBe(avatarOf('relay-img').sha256)
		expect(out.revision).toBe(l.revision + 1)
		expect((await sync(a.slug, r.source)).inSync).toBe(true)
		const stored = await pg.query(
			`SELECT 1 FROM agent_avatars WHERE sha256 = '${avatarOf('relay-img').sha256}'`
		)
		expect(stored.rows).toHaveLength(1)
		const log = await pg.query(`SELECT 1 FROM registry_revisions WHERE agent_id = '${a.id}'`)
		expect(log.rows).toHaveLength(3)
	})

	it('takes only the chosen fields', async () => {
		const KB = 'b2'.repeat(32)
		const r = fakeRelay({ [KB]: mk(KB, 'New Name', 'New about') })
		const a = await create('Keep Name', { about: 'Keep about' })
		const l = await link(a.slug, a.revision, KB, r.source)
		const out = await applyRelayValues(
			'acme',
			a.slug,
			{ action: 'use_relay', base_revision: l.revision, fields: ['about'] },
			event(),
			r.source,
			db
		)
		expect(out.name).toBe('Keep Name')
		expect(out.about).toBe('New about')
	})

	it('rolls back whole when the relay name is taken by another live agent', async () => {
		const KC = 'c3'.repeat(32)
		const r = fakeRelay({ [KC]: mk(KC, 'Taken Name', 'x', PIC) }, { [KC]: 'img-c' })
		await create('Taken Name')
		const a = await create('Mine')
		const l = await link(a.slug, a.revision, KC, r.source)
		await rejects(
			applyRelayValues(
				'acme',
				a.slug,
				{ action: 'use_relay', base_revision: l.revision },
				event(),
				r.source,
				db
			),
			409,
			/already exists/
		)
		const still = await pg.query<{ name: string; revision: number }>(
			`SELECT name, revision FROM agents WHERE id = '${a.id}'`
		)
		expect(still.rows[0]).toEqual({ name: 'Mine', revision: l.revision })
	})

	it('fails with 502 when the relay picture cannot be read', async () => {
		const KD = 'd4'.repeat(32)
		const r = fakeRelay({ [KD]: mk(KD, 'Blurry', '', PIC) })
		const a = await create('Blurry')
		const l = await link(a.slug, a.revision, KD, r.source)
		await rejects(
			applyRelayValues(
				'acme',
				a.slug,
				{ action: 'use_relay', base_revision: l.revision },
				event(),
				r.source,
				db
			),
			502,
			/relay picture/
		)
	})
})

describe('picker', () => {
	it('lists relay agents not linked anywhere, likely matches first', async () => {
		const KE = 'e5'.repeat(32)
		const KF = 'f6'.repeat(32)
		const r = fakeRelay({
			[KE]: mk(KE, 'Zed'),
			[KF]: mk(KF, 'Picker Match'),
			[K1]: mk(K1, 'Prime'),
		})
		const a = await create('Picker Match')
		const s = await sync(a.slug, r.source)
		const keys = s.candidates.map((c) => c.pubkey)
		expect(keys).not.toContain(K1)
		expect(keys[0]).toBe(KF)
		expect(s.candidates[0]?.match.name).toBe(true)
		expect(keys).toContain(KE)
	})
})

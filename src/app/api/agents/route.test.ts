import { createHash } from 'node:crypto'
import { schnorr } from '@noble/curves/secp256k1.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RegistryError } from '../../../lib/projects'

vi.mock('server-only', () => ({}))

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')
const secret = schnorr.utils.randomSecretKey()
const OWNER = hex(schnorr.getPublicKey(secret))
const state = vi.hoisted(() => ({
	owner: true,
	created: [] as unknown[],
	edits: [] as unknown[],
	agent: null as Record<string, unknown> | null,
}))

vi.mock('../../../lib/auth', () => {
	class OwnerRequired extends Error {}
	return {
		OwnerRequired,
		requireOwner: async () => {
			if (!state.owner) throw new OwnerRequired()
			return { via: 'proxy', user: 'owner' }
		},
		ownerPubkeys: () => [OWNER],
		publicOrigin: () => 'https://hive.example',
	}
})
vi.mock('../../../lib/history', () => ({
	historyEnabled: () => true,
	activeHive: async () => 'acme',
}))
vi.mock('../../../lib/agent-records', () => ({
	listAgents: async (_hive: string, opts: { archived?: boolean }) => [{ slug: 'gale', opts }],
	getAgent: async (_hive: string, slug: string) => (slug === 'gale' ? state.agent : null),
	listAgentRevisions: async () => [],
	createAgent: async (_hive: string, input: unknown) => {
		state.created.push(input)
		return { slug: 'gale' }
	},
	applyAgentEdit: async (_hive: string, slug: string, patch: { base_revision: number }) => {
		if (patch.base_revision !== 1)
			throw new RegistryError('Someone else changed this since you opened it.', 409)
		state.edits.push([slug, patch])
		return { slug }
	},
}))

const list = await import('./route')
const one = await import('./[slug]/route')
const exp = await import('./[slug]/export/route')

const sha = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex')

function auth(url: string, body: string): string {
	const event = {
		pubkey: OWNER,
		created_at: Math.floor(Date.now() / 1000),
		kind: 27235,
		tags: [
			['u', url],
			['method', 'POST'],
			['payload', sha(body)],
		],
		content: '',
	}
	const id = sha(
		JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content])
	)
	const sig = hex(schnorr.sign(Buffer.from(id, 'hex'), secret))
	return `Nostr ${Buffer.from(JSON.stringify({ ...event, id, sig })).toString('base64')}`
}

const post = (url: string, body: string, headers: Record<string, string> = {}) =>
	new Request(url, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: auth(url, body),
			...headers,
		},
		body,
	})

const slugParams = (slug: string) => ({ params: Promise.resolve({ slug }) })
const BASE = 'https://hive.example/api/agents'

beforeEach(() => {
	state.owner = true
	state.created.length = 0
	state.edits.length = 0
	state.agent = {
		slug: 'gale',
		name: 'Gale',
		role: null,
		about: null,
		personaLine: null,
		instructions: 'Go fast.',
		defaultModel: null,
		runtime: null,
		homeChannelId: null,
		project: null,
		avatarSha256: null,
		avatarPath: null,
		revision: 1,
		archivedAt: null,
		createdAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-01T00:00:00.000Z',
		identities: [],
	}
})

describe('GET /api/agents (#221)', () => {
	it('lists for the owner, with archived on request', async () => {
		const res = await list.GET(new Request(`${BASE}?archived=1`))
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({ agents: [{ slug: 'gale', opts: { archived: true } }] })
		const live = await list.GET(new Request(BASE))
		expect(((await live.json()) as { agents: { opts: unknown }[] }).agents[0]?.opts).toEqual({
			archived: false,
		})
	})

	it('needs the owner', async () => {
		state.owner = false
		expect((await list.GET(new Request(BASE))).status).toBe(403)
	})
})

describe('POST /api/agents (#221)', () => {
	const body = JSON.stringify({ set: { name: 'Gale' } })

	it('creates from a signed body', async () => {
		const res = await list.POST(post(BASE, body))
		expect(res.status).toBe(200)
		expect(state.created).toHaveLength(1)
	})

	it('needs the owner session', async () => {
		state.owner = false
		expect((await list.POST(post(BASE, body))).status).toBe(403)
		expect(state.created).toHaveLength(0)
	})

	it('needs a valid signature', async () => {
		const res = await list.POST(post(BASE, body, { authorization: auth(BASE, '{}') }))
		expect(res.status).toBe(401)
	})

	it('answers 400 with the first problem for a body over a limit', async () => {
		const res = await list.POST(post(BASE, JSON.stringify({ set: { name: 'x'.repeat(65) } })))
		expect(res.status).toBe(400)
		expect(state.created).toHaveLength(0)
	})

	it('takes a 32,000-character multi-byte instructions body past the 64KB default cap', async () => {
		const big = JSON.stringify({ set: { name: 'Gale', instructions: '日'.repeat(32000) } })
		expect(Buffer.byteLength(big)).toBeGreaterThan(64_000)
		expect((await list.POST(post(BASE, big))).status).toBe(200)
	})

	it('still caps the body', async () => {
		const huge = JSON.stringify({ set: { name: 'Gale', about: 'x'.repeat(250_000) } })
		expect((await list.POST(post(BASE, huge))).status).toBe(413)
	})
})

describe('/api/agents/[slug] (#221)', () => {
	it('GET returns the agent and its revisions to the owner', async () => {
		const res = await one.GET(new Request(`${BASE}/gale`), slugParams('gale'))
		expect(res.status).toBe(200)
		expect(Object.keys((await res.json()) as object)).toEqual(['agent', 'revisions'])
	})

	it('GET needs the owner and 404s an unknown or malformed slug', async () => {
		state.owner = false
		expect((await one.GET(new Request(`${BASE}/gale`), slugParams('gale'))).status).toBe(403)
		state.owner = true
		expect((await one.GET(new Request(`${BASE}/nobody`), slugParams('nobody'))).status).toBe(404)
		expect((await one.GET(new Request(`${BASE}/Bad`), slugParams('Bad'))).status).toBe(404)
	})

	it('POST applies a signed edit and passes a stale one through as 409', async () => {
		const url = `${BASE}/gale`
		const ok = JSON.stringify({ base_revision: 1, set: { archived: true } })
		expect((await one.POST(post(url, ok), slugParams('gale'))).status).toBe(200)
		expect(state.edits).toHaveLength(1)
		const stale = JSON.stringify({ base_revision: 0, set: { role: 'x' } })
		expect((await one.POST(post(url, stale), slugParams('gale'))).status).toBe(409)
	})

	it('POST needs the owner and a signature for this slug’s URL', async () => {
		const body = JSON.stringify({ base_revision: 1, set: {} })
		state.owner = false
		expect((await one.POST(post(`${BASE}/gale`, body), slugParams('gale'))).status).toBe(403)
		state.owner = true
		const wrongUrl = post(`${BASE}/gale`, body, { authorization: auth(`${BASE}/pike`, body) })
		expect((await one.POST(wrongUrl, slugParams('gale'))).status).toBe(401)
	})
})

describe('GET /api/agents/[slug]/export (#221)', () => {
	const get = (slug: string, q = '') =>
		exp.GET(new Request(`${BASE}/${slug}/export${q}`), slugParams(slug))

	it('downloads JSON by default', async () => {
		const res = await get('gale')
		expect(res.status).toBe(200)
		expect(res.headers.get('content-disposition')).toBe('attachment; filename="gale.json"')
		const out = (await res.json()) as Record<string, unknown>
		expect(out['instructions']).toBe('Go fast.')
		expect(out).not.toHaveProperty('id')
	})

	it('downloads Markdown with the instructions', async () => {
		const res = await get('gale', '?format=md')
		expect(res.headers.get('content-disposition')).toBe('attachment; filename="gale.md"')
		expect(res.headers.get('content-type')).toContain('text/markdown')
		expect(await res.text()).toContain('Go fast.')
	})

	it('is owner-only, 400s a bad format and 404s an unknown agent', async () => {
		expect((await get('gale', '?format=xml')).status).toBe(400)
		expect((await get('nobody')).status).toBe(404)
		state.owner = false
		expect((await get('gale')).status).toBe(403)
	})
})

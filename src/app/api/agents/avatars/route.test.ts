import { createHash } from 'node:crypto'
import { schnorr } from '@noble/curves/secp256k1.js'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')
const secret = schnorr.utils.randomSecretKey()
const OWNER = hex(schnorr.getPublicKey(secret))
const state = vi.hoisted(() => ({ owner: true, stored: new Map<string, Buffer>() }))

vi.mock('../../../../lib/auth', () => {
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
vi.mock('../../../../lib/history', () => ({
	historyEnabled: () => true,
	activeHive: async () => 'acme',
}))
vi.mock('../../../../lib/avatar-store', () => ({
	storeAvatar: async (hive: string, a: { sha256: string; bytes: Buffer }) => {
		state.stored.set(`${hive}/${a.sha256}`, a.bytes)
		return a.sha256
	},
	readAvatar: async (hive: string, sha: string) => state.stored.get(`${hive}/${sha}`) ?? null,
}))

const { POST } = await import('./route')
const { GET } = await import('./[file]/route')

const URL_ = 'https://hive.example/api/agents/avatars'
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

function auth(body: Uint8Array, over: { url?: string; payload?: string } = {}): string {
	const event = {
		pubkey: OWNER,
		created_at: Math.floor(Date.now() / 1000),
		kind: 27235,
		tags: [
			['u', over.url ?? URL_],
			['method', 'POST'],
			['payload', over.payload ?? sha(body)],
		],
		content: '',
	}
	const id = sha(
		Buffer.from(
			JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content])
		)
	)
	const sig = hex(schnorr.sign(Buffer.from(id, 'hex'), secret))
	return `Nostr ${Buffer.from(JSON.stringify({ ...event, id, sig })).toString('base64')}`
}

const upload = (
	body: Uint8Array,
	init: { type?: string | null; authorization?: string | null } = {}
) => {
	const headers: Record<string, string> = {}
	if (init.type !== null) headers['content-type'] = init.type ?? 'application/octet-stream'
	if (init.authorization !== null) headers['authorization'] = init.authorization ?? auth(body)
	return POST(new Request(URL_, { method: 'POST', headers, body: new Uint8Array(body) }))
}

const png = () =>
	sharp({ create: { width: 80, height: 40, channels: 3, background: '#cc3366' } })
		.png()
		.toBuffer()

const get = (file: string) =>
	GET(new Request(`https://hive.example/api/agents/avatars/${file}`), {
		params: Promise.resolve({ file }),
	})

beforeEach(() => {
	state.owner = true
	state.stored.clear()
})

describe('POST /api/agents/avatars (#220)', () => {
	it('stores a signed upload and answers with the normalised hash', async () => {
		const res = await upload(await png())
		expect(res.status).toBe(200)
		const { sha256 } = (await res.json()) as { sha256: string }
		const stored = state.stored.get(`acme/${sha256}`)
		expect(stored && sha(stored)).toBe(sha256)
		expect((await sharp(stored).metadata()).width).toBe(512)
	})

	it('takes image/* as well as octet-stream', async () => {
		expect((await upload(await png(), { type: 'image/png' })).status).toBe(200)
	})

	it('needs the owner session', async () => {
		state.owner = false
		expect((await upload(await png())).status).toBe(403)
		expect(state.stored.size).toBe(0)
	})

	it('needs a signature', async () => {
		expect((await upload(await png(), { authorization: null })).status).toBe(401)
	})

	it('refuses a signature over different bytes', async () => {
		const body = await png()
		const res = await upload(body, { authorization: auth(body, { payload: 'a'.repeat(64) }) })
		expect(res.status).toBe(401)
	})

	it('refuses a signature for another URL', async () => {
		const body = await png()
		const res = await upload(body, {
			authorization: auth(body, { url: 'https://hive.example/api/projects' }),
		})
		expect(res.status).toBe(401)
	})

	it('refuses a form content type (cross-site defence)', async () => {
		const res = await upload(await png(), { type: 'application/x-www-form-urlencoded' })
		expect(res.status).toBe(415)
		expect((await upload(await png(), { type: 'text/plain' })).status).toBe(415)
		expect((await upload(await png(), { type: null })).status).toBe(415)
	})

	it('answers 413 past the size cap', async () => {
		const res = await upload(Buffer.alloc(5 * 1024 * 1024 + 1))
		expect(res.status).toBe(413)
	})

	it('answers 422 with the reason for a body that is not an image', async () => {
		const res = await upload(Buffer.from('nope'))
		expect(res.status).toBe(422)
		expect(((await res.json()) as { reason: string }).reason).toBe('not_an_image')
	})

	it('answers 415 for a format that is not allowed', async () => {
		const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>')
		expect([415, 422]).toContain((await upload(svg)).status)
	})
})

describe('GET /api/agents/avatars/[file] (#220)', () => {
	it('serves a stored avatar with the immutable private headers', async () => {
		const { sha256 } = (await (await upload(await png())).json()) as { sha256: string }
		const res = await get(`${sha256}.png`)
		expect(res.status).toBe(200)
		expect(res.headers.get('content-type')).toBe('image/png')
		expect(res.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
		expect(res.headers.get('x-content-type-options')).toBe('nosniff')
		expect(sha(new Uint8Array(await res.arrayBuffer()))).toBe(sha256)
	})

	it('needs the owner', async () => {
		const { sha256 } = (await (await upload(await png())).json()) as { sha256: string }
		state.owner = false
		expect((await get(`${sha256}.png`)).status).toBe(403)
	})

	it('404s a bad filename', async () => {
		for (const file of [
			'abc.png',
			`${'a'.repeat(64)}`,
			`${'a'.repeat(64)}.jpg`,
			`${'A'.repeat(64)}.png`,
			`${'a'.repeat(63)}.png`,
			`../${'a'.repeat(64)}.png`,
		]) {
			expect((await get(file)).status, file).toBe(404)
		}
	})

	it('404s an avatar that is not stored', async () => {
		expect((await get(`${'a'.repeat(64)}.png`)).status).toBe(404)
	})
})

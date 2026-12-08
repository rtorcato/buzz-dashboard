import { z } from 'zod'
import { AI_KINDS, AiInputSchema, checkEndpoint, needsKey } from '@/lib/ai-config'
import { listModels } from '@/lib/ai-provider'
import {
	AiInputError,
	addAi,
	loadAi,
	loadAis,
	openKey,
	removeAi,
	setDefaultAi,
	toPublic,
	updateAi,
} from '@/lib/ai-store'
import { OwnerRequired, requireOwner } from '@/lib/auth'

// Settings → AI (#246). Owner only, checked inside this handler. A key comes
// in once and never goes back out: answers carry the list without keys, and
// every answer is no-store.

const KEY = z.string().max(500)

const BodySchema = z.discriminatedUnion('op', [
	z.object({ op: z.literal('list') }),
	z.object({
		op: z.literal('check'),
		kind: z.enum(AI_KINDS),
		baseUrl: z.string().max(500).nullable().default(null),
		key: KEY.default(''),
	}),
	z.object({ op: z.literal('status'), id: z.string().max(40) }),
	z.object({ op: z.literal('add'), ai: AiInputSchema, key: KEY.default('') }),
	z.object({
		op: z.literal('update'),
		id: z.string().max(40),
		name: z.string().max(40).optional(),
		model: z.string().max(200).optional(),
		canSeeDiffs: z.boolean().optional(),
		kind: z.enum(AI_KINDS).optional(),
		baseUrl: z.string().max(500).nullable().optional(),
		key: KEY.optional(),
	}),
	z.object({ op: z.literal('remove'), id: z.string().max(40) }),
	z.object({ op: z.literal('default'), id: z.string().max(40) }),
])

const NO_STORE = { 'Cache-Control': 'no-store' }
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE })

export async function POST(request: Request) {
	if (!request.headers.get('content-type')?.startsWith('application/json')) {
		return json({ error: 'expected JSON' }, 415)
	}
	let owner: Awaited<ReturnType<typeof requireOwner>>
	try {
		owner = await requireOwner()
	} catch (err) {
		if (err instanceof OwnerRequired) return json({ error: 'owner sign-in required' }, 403)
		throw err
	}
	const body = BodySchema.safeParse(await request.json().catch(() => null))
	if (!body.success) return json({ error: 'bad request' }, 400)
	const b = body.data
	try {
		if (b.op === 'list') return json({ ais: toPublic(await loadAis(owner)) })
		if (b.op === 'check') {
			const ep = checkEndpoint(b.kind, b.baseUrl)
			if (!ep.ok) return json({ ok: false, error: ep.reason })
			const r = await listModels(b.kind, ep.url, b.key.trim() || null)
			return json(r.ok ? { ok: true, models: r.value } : { ok: false, error: r.error })
		}
		if (b.op === 'status') {
			const ai = await loadAi(owner, b.id)
			if (!ai) return json({ error: 'no such AI' }, 404)
			const key = openKey(ai)
			if (needsKey(ai.kind) && key === null)
				return json({ ok: false, error: 'Enter the key again.' })
			const r = await listModels(ai.kind, ai.baseUrl, key)
			return json(r.ok ? { ok: true } : { ok: false, error: r.error })
		}
		const next =
			b.op === 'add'
				? await addAi(owner, b.ai, b.key)
				: b.op === 'update'
					? await updateAi(owner, b.id, b)
					: b.op === 'remove'
						? await removeAi(owner, b.id)
						: await setDefaultAi(owner, b.id)
		return json({ ais: toPublic(next) })
	} catch (err) {
		if (err instanceof AiInputError) return json({ error: err.message }, 400)
		// Never the cause: it could carry a key.
		console.error('AI settings failed:', err instanceof Error ? err.name : 'error')
		return json({ error: 'That did not save.' }, 500)
	}
}

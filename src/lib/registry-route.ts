import 'server-only'

import type { z } from 'zod'
import { OwnerRequired, ownerPubkeys, publicOrigin, requireOwner } from './auth'
import { activeHive, historyEnabled } from './history'
import { RegistryError, verifySignedEdit } from './projects'
import type { NostrEvent } from './relay'

// The shared front of the registry's API routes (#166).

const json = (body: unknown, status: number) =>
	Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** The hive key for a read, or a response saying why there is none. */
export async function registryHive(): Promise<{ hive: string } | { response: Response }> {
	// The registry lives in the history store (Devastator's call on #166).
	if (!historyEnabled()) return { response: new Response(null, { status: 404 }) }
	let hive: string | null = null
	try {
		hive = await activeHive()
	} catch {
		hive = null
	}
	return hive ? { hive } : { response: json({ error: 'no relay configured' }, 503) }
}

type Authorized = { hive: string; body: Buffer; event: NostrEvent }

/**
 * The checks every signed write shares: the registry is on, the content type is
 * one a cross-site form can't send, the owner is signed in, the body fits
 * `maxBytes`, and a NIP-98 event in the Authorization header, signed by an
 * owner key, names this exact URL and method with the body's hash. Under Nostr
 * sign-in the event must come from the session's own key.
 */
async function authorizeWrite(
	request: Request,
	path: string,
	opts: { contentType: (type: string) => boolean; unsupported: string; maxBytes: number }
): Promise<Authorized | { response: Response }> {
	const h = await registryHive()
	if ('response' in h) return h
	// None of these types is allowed in a cross-site form post, so each needs a
	// CORS preflight, which nothing here answers.
	if (!opts.contentType(request.headers.get('content-type') ?? '')) {
		return { response: json({ error: opts.unsupported }, 415) }
	}
	let owner: Awaited<ReturnType<typeof requireOwner>>
	try {
		owner = await requireOwner()
	} catch (err) {
		if (err instanceof OwnerRequired) {
			return { response: json({ error: 'owner sign-in required' }, 403) }
		}
		throw err
	}
	const origin = publicOrigin()
	if (!origin) {
		return { response: json({ error: 'AUTH_PUBLIC_URL is needed to sign edits' }, 503) }
	}
	const body = await readCapped(request, opts.maxBytes)
	if (!body) return { response: json({ error: 'too large' }, 413) }
	const signed = verifySignedEdit(request.headers.get('authorization'), {
		url: `${origin}${path}`,
		method: 'POST',
		body,
		owners: ownerPubkeys(),
		now: Math.floor(Date.now() / 1000),
	})
	if ('error' in signed) {
		return {
			response: json({ error: signed.error }, signed.error === 'not the owner' ? 403 : 401),
		}
	}
	// Under Nostr sign-in, the edit is signed by the key that signed in.
	if (owner.via === 'nostr' && owner.pubkey !== signed.event.pubkey) {
		return { response: json({ error: 'signed by a different key than the session' }, 403) }
	}
	return { hive: h.hive, body, event: signed.event }
}

/** Null for a signed-in owner, else the response that refuses a read. */
export async function ownerReadGuard(): Promise<Response | null> {
	try {
		await requireOwner()
		return null
	} catch (err) {
		if (err instanceof OwnerRequired) return json({ error: 'owner sign-in required' }, 403)
		throw err
	}
}

/** The request body, or null once it passes `max` bytes (read no further). */
async function readCapped(request: Request, max: number): Promise<Buffer | null> {
	const declared = Number(request.headers.get('content-length'))
	if (Number.isFinite(declared) && declared > max) return null
	if (!request.body) return Buffer.alloc(0)
	const chunks: Uint8Array[] = []
	let size = 0
	const reader = request.body.getReader()
	for (;;) {
		const { done, value } = await reader.read()
		if (done) break
		size += value.byteLength
		if (size > max) {
			await reader.cancel()
			return null
		}
		chunks.push(value)
	}
	return Buffer.concat(chunks)
}

/**
 * Runs one signed registry write. The request needs the owner's session and a
 * NIP-98 event in its Authorization header, signed by an owner key (the
 * session's own key under Nostr sign-in), naming this exact URL and method,
 * with the body's hash. Then the body is parsed with `schema` and `run` gets
 * the hive, the input and the signed event.
 */
export async function signedWrite<S extends z.ZodType>(
	request: Request,
	path: string,
	schema: S,
	run: (hive: string, input: z.infer<S>, event: NostrEvent) => Promise<unknown>,
	/** `maxBytes` lifts the 64,000-byte body cap for records with long text. */
	opts: { maxBytes?: number } = {}
): Promise<Response> {
	const auth = await authorizeWrite(request, path, {
		contentType: (type) => type.startsWith('application/json'),
		unsupported: 'expected JSON',
		maxBytes: opts.maxBytes ?? 64_000,
	})
	if ('response' in auth) return auth.response
	let raw: unknown
	try {
		raw = JSON.parse(auth.body.toString('utf8'))
	} catch {
		return json({ error: 'bad request' }, 400)
	}
	const input = schema.safeParse(raw)
	if (!input.success) {
		return json({ error: input.error.issues[0]?.message ?? 'bad request' }, 400)
	}
	try {
		return json(await run(auth.hive, input.data, auth.event), 200)
	} catch (err) {
		if (err instanceof RegistryError) return json({ error: err.message }, err.status)
		throw err
	}
}

/**
 * Runs one signed binary upload (#220): the same checks as signedWrite, but
 * the body is raw bytes (`application/octet-stream` or `image/*`, both of which
 * need a CORS preflight) of at most `maxBytes`, and the NIP-98 payload tag is
 * the sha256 of those bytes. `run` gets the hive, the bytes and the signed event.
 */
export async function signedUpload(
	request: Request,
	path: string,
	maxBytes: number,
	run: (hive: string, bytes: Buffer, event: NostrEvent) => Promise<Response>
): Promise<Response> {
	const auth = await authorizeWrite(request, path, {
		contentType: (type) => /^(application\/octet-stream|image\/[a-z0-9.+-]+)\s*(;|$)/i.test(type),
		unsupported: 'expected an image or application/octet-stream body',
		maxBytes,
	})
	if ('response' in auth) return auth.response
	try {
		return await run(auth.hive, auth.body, auth.event)
	} catch (err) {
		if (err instanceof RegistryError) return json({ error: err.message }, err.status)
		throw err
	}
}

export { json }

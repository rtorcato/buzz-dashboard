// Owner-signed writes from the browser (#169). The NIP-07 extension signs;
// this module only builds what it signs and posts the result. No key is ever
// in the page or on the server.

import type { EventTemplate } from './channel-admin'

export type SignedEvent = EventTemplate & {
	id: string
	pubkey: string
	sig: string
}

type Nip07 = {
	getPublicKey: () => Promise<string>
	signEvent: (e: EventTemplate) => Promise<SignedEvent>
}

/** The page's NIP-07 extension, or null when there is none. */
export const nostrExtension = (): Nip07 | null =>
	typeof window === 'undefined' ? null : ((window as { nostr?: Nip07 }).nostr ?? null)

/** Thrown with a sentence the owner can act on. */
export class SignError extends Error {}

const now = () => Math.floor(Date.now() / 1000)

async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))

async function sign(n: Nip07, template: EventTemplate): Promise<SignedEvent> {
	try {
		return await n.signEvent(template)
	} catch {
		throw new SignError("The extension didn't sign it. Nothing more was sent.")
	}
}

/** `Nostr <base64>`: NIP-98 HTTP auth for a POST of `body` to `url`. */
export async function httpAuth(n: Nip07, url: string, body: string): Promise<string> {
	return httpAuthFor(n, url, await sha256Hex(body))
}

/** The same, for a body already hashed (a binary upload). */
async function httpAuthFor(n: Nip07, url: string, payloadHash: string): Promise<string> {
	const event = await sign(n, {
		kind: 27235,
		created_at: now(),
		tags: [
			['u', url],
			['method', 'POST'],
			['nonce', crypto.randomUUID()],
			['payload', payloadHash],
		],
		content: '',
	})
	return `Nostr ${base64(JSON.stringify(event))}`
}

const errorOf = async (res: Response, fallback: string) => {
	const body = (await res.json().catch(() => null)) as { error?: unknown }
	return typeof body?.error === 'string' ? body.error : fallback
}

/**
 * Signs one owner event and its relay auth, then hands both to a dashboard
 * route (`/api/channels/admin` unless told otherwise), which checks them and
 * passes them to the relay unchanged. Answers the signed event.
 */
export async function relayWrite(
	n: Nip07,
	relayEventsUrl: string,
	template: EventTemplate,
	route = '/api/channels/admin'
): Promise<SignedEvent> {
	const event = await sign(n, template)
	const body = JSON.stringify(event)
	const authorization = await httpAuth(n, relayEventsUrl, body)
	const res = await fetch(route, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ body, authorization }),
	})
	if (!res.ok) {
		throw new SignError(await errorOf(res, 'The relay refused the change.'))
	}
	return event
}

/**
 * One owner-signed agent config read (#194), sent straight from this browser
 * to `<relay>/<path>` with NIP-98 auth for `[filter]`. The dashboard server
 * never sees the request or the answer, so prompts never reach it.
 */
export async function configRead(
	n: Nip07,
	relay: string,
	path: 'query' | 'count',
	filter: Record<string, unknown>
): Promise<unknown> {
	const url = `${relay}/${path}`
	const body = JSON.stringify([filter])
	let res: Response
	try {
		res = await fetch(url, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				authorization: await httpAuth(n, url, body),
			},
			body,
			credentials: 'omit',
			redirect: 'error',
			cache: 'no-store',
		})
	} catch (err) {
		if (err instanceof SignError) throw err
		throw new SignError("Can't reach the Buzz relay from this browser.")
	}
	if (!res.ok) {
		throw new SignError(
			(await errorOf(res, `The relay refused the read (${res.status}).`)).slice(0, 200)
		)
	}
	return res.json()
}

export type ConfigSaveAnswer = { ok: true; event: SignedEvent } | { ok: false; message: string }

/**
 * Signs one agent config revision (#195) and posts it straight from this
 * browser to `<relay>/events` with NIP-98 auth, like the reads in #194, so
 * the instructions never pass through the dashboard server. The relay
 * checks `prev` and refuses a stale one with a `conflict:` message.
 */
export async function configWrite(
	n: Nip07,
	relay: string,
	template: EventTemplate
): Promise<ConfigSaveAnswer> {
	const event = await sign(n, template)
	const url = `${relay}/events`
	const body = JSON.stringify(event)
	let res: Response
	try {
		res = await fetch(url, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				authorization: await httpAuth(n, url, body),
			},
			body,
			credentials: 'omit',
			redirect: 'error',
			cache: 'no-store',
		})
	} catch (err) {
		if (err instanceof SignError) throw err
		return {
			ok: false,
			message: "Can't reach the Buzz relay from this browser.",
		}
	}
	const answer = (await res.json().catch(() => null)) as {
		accepted?: unknown
		message?: unknown
		error?: unknown
		event_id?: unknown
	} | null
	const said =
		typeof answer?.message === 'string' && answer.message
			? answer.message
			: typeof answer?.error === 'string'
				? answer.error
				: ''
	// A duplicate is the same revision already accepted.
	if (/^duplicate:/.test(said)) return { ok: true, event }
	if (!res.ok || answer?.accepted === false) {
		return {
			ok: false,
			message: said || `The relay refused it (${res.status}).`,
		}
	}
	// Only the relay's own yes counts. A 200 from anything else (a proxy's
	// HTML page, an empty body) isn't proof the revision was published.
	if (answer?.accepted === true || answer?.event_id === event.id) {
		return { ok: true, event }
	}
	return {
		ok: false,
		message: "The relay's answer wasn't readable, so it may not have saved. Reload to check.",
	}
}

/** A signed registry write (#166): a NIP-98 event for this URL and body. */
export async function registryWrite(n: Nip07, path: string, payload: unknown): Promise<unknown> {
	const body = JSON.stringify(payload)
	const res = await fetch(path, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: await httpAuth(n, `${location.origin}${path}`, body),
		},
		body,
	})
	if (!res.ok) {
		throw new SignError(await errorOf(res, "The dashboard didn't save it."))
	}
	return res.json().catch(() => null)
}

/**
 * An owner-signed avatar upload (#220): the raw image bytes, with a NIP-98
 * event whose payload tag is the sha256 of those bytes. Answers the hash of
 * the 512 x 512 PNG the server made from it.
 */
export async function avatarUpload(n: Nip07, image: Blob): Promise<string> {
	const bytes = await image.arrayBuffer()
	const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('')
	const path = '/api/agents/avatars'
	const res = await fetch(path, {
		method: 'POST',
		headers: {
			'content-type': image.type === 'image/png' ? 'image/png' : 'application/octet-stream',
			authorization: await httpAuthFor(n, `${location.origin}${path}`, hash),
		},
		body: bytes,
	})
	if (!res.ok) throw new SignError(await errorOf(res, "The dashboard didn't save the picture."))
	const out = (await res.json().catch(() => null)) as { sha256?: unknown } | null
	if (typeof out?.sha256 !== 'string') throw new SignError('The dashboard sent no picture hash.')
	return out.sha256
}

// One owner-authenticated WebSocket to the relay, in the owner's browser
// (#246 step 3). It answers the relay's NIP-42 challenge with the owner's
// NIP-07 extension, publishes the question and listens for the reply in its
// thread. The dashboard server is not in the path: it never sees either text.
//
// Browser only. Every signature goes through `signEvent` with a template from
// ask-sign.ts, which refuses any kind but 9 and 22242.

import { verifyEvent } from 'nostr-tools/pure'
import { AskSignError, assertAllowedKind, authTemplate } from './ask-sign'
import type { EventTemplate } from './channel-admin'
import type { SignedEvent } from './nostr-browser'

export type AskSigner = {
	signEvent: (e: EventTemplate) => Promise<SignedEvent>
}

export type Filter = Record<string, unknown>

/** The slice of the WebSocket API used here, so tests can stand in for it. */
export type SocketLike = {
	readyState: number
	send(data: string): void
	close(): void
	onopen: (() => void) | null
	onmessage: ((e: { data: unknown }) => void) | null
	onclose: (() => void) | null
	onerror: (() => void) | null
}
export type SocketFactory = (url: string) => SocketLike

export type AskSocket = {
	/** Resolves when the relay accepts the event; a `duplicate:` counts as accepted. */
	publish(event: SignedEvent): Promise<void>
	/** Streams matching events; returns the way to stop. Events with a bad signature are dropped. */
	subscribe(
		filter: Filter,
		onEvent: (e: SignedEvent) => void,
		onClosed?: (why: string) => void
	): () => void
	/** False once the connection has dropped or been closed; open a new one then. */
	isOpen(): boolean
	close(): void
}

export type AskSocketOptions = {
	/** Called once when a signed-in connection drops by itself (not through `close()`). */
	onDrop?: () => void
}

const OPEN = 1
/** How long to wait for the relay's AUTH challenge before assuming none is needed. */
const CHALLENGE_MS = 4_000
const OK_MS = 10_000
/** How long to wait for the connection to open at all. */
const OPEN_MS = 10_000

const now = () => Math.floor(Date.now() / 1000)

/** The relay's own words, trimmed, so a long or odd message can't flood the panel. */
const said = (m: unknown) =>
	typeof m === 'string' && m
		? [...m]
				.map((ch) => (ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f ? ' ' : ch))
				.join('')
				.slice(0, 200)
		: ''

function refusal(message: string): AskSignError {
	if (/^restricted:/.test(message)) {
		return new AskSignError(
			message.replace(/^restricted:\s*/, '') || "The relay doesn't allow that."
		)
	}
	if (/^auth-required:/.test(message)) {
		return new AskSignError("The relay didn't accept your sign-in. Try again.")
	}
	return new AskSignError(message || 'The relay refused the message.')
}

const isSigned = (e: unknown): e is SignedEvent =>
	typeof e === 'object' &&
	e !== null &&
	typeof (e as SignedEvent).id === 'string' &&
	typeof (e as SignedEvent).pubkey === 'string' &&
	typeof (e as SignedEvent).content === 'string' &&
	Array.isArray((e as SignedEvent).tags)

/**
 * Opens the socket and signs in. Rejects with a sentence the owner can act on
 * when the relay can't be reached, or when the extension won't sign.
 */
export function openAskSocket(
	url: string,
	signer: AskSigner,
	factory: SocketFactory = (u) => new WebSocket(u) as unknown as SocketLike,
	options: AskSocketOptions = {}
): Promise<AskSocket> {
	return new Promise((resolve, reject) => {
		let ws: SocketLike
		try {
			ws = factory(url)
		} catch {
			reject(new AskSignError("Can't reach the Buzz relay from this browser."))
			return
		}
		let ready = false
		let settled = false
		let closedByUs = false
		// One guard at a time: the connection opening, then the sign-in answered.
		let guard: ReturnType<typeof setTimeout> | undefined
		const waiting = new Map<string, { ok: () => void; fail: (e: Error) => void }>()
		const subs = new Map<
			string,
			{ onEvent: (e: SignedEvent) => void; onClosed?: (w: string, dropped: boolean) => void }
		>()
		let authId: string | null = null

		const fail = (e: Error) => {
			clearTimeout(guard)
			if (!settled) {
				settled = true
				reject(e)
				// A connection that never signed in is no use to anyone.
				closedByUs = true
				try {
					ws.close()
				} catch {
					// already gone
				}
			}
			for (const w of waiting.values()) w.fail(e)
			waiting.clear()
		}
		const done = () => {
			clearTimeout(guard)
			if (settled) return
			settled = true
			ready = true
			resolve(socket)
		}
		const send = (frame: unknown[]) => ws.send(JSON.stringify(frame))

		const socket: AskSocket = {
			publish(event) {
				return new Promise<void>((ok, bad) => {
					try {
						assertAllowedKind(event.kind)
					} catch (e) {
						bad(e as Error)
						return
					}
					if (!ready || ws.readyState !== OPEN) {
						bad(new AskSignError('The connection to Buzz dropped. Try again.'))
						return
					}
					const timer = setTimeout(() => {
						waiting.delete(event.id)
						bad(new AskSignError("The relay didn't answer. The message may not have posted."))
					}, OK_MS)
					waiting.set(event.id, {
						ok: () => {
							clearTimeout(timer)
							ok()
						},
						fail: (e) => {
							clearTimeout(timer)
							bad(e)
						},
					})
					send(['EVENT', event])
				})
			},
			subscribe(filter, onEvent, onClosed) {
				const id = crypto.randomUUID()
				subs.set(id, { onEvent, onClosed })
				if (ready && ws.readyState === OPEN) send(['REQ', id, filter])
				return () => {
					if (!subs.delete(id)) return
					if (ws.readyState === OPEN) send(['CLOSE', id])
				}
			},
			isOpen: () => ready && ws.readyState === OPEN,
			close() {
				closedByUs = true
				subs.clear()
				ws.close()
			},
		}

		guard = setTimeout(
			() => fail(new AskSignError("Can't reach the Buzz relay from this browser.")),
			OPEN_MS
		)
		ws.onopen = () => {
			// A relay that wants a sign-in sends a challenge straight away.
			clearTimeout(guard)
			guard = setTimeout(done, CHALLENGE_MS)
		}
		ws.onerror = () => fail(new AskSignError("Can't reach the Buzz relay from this browser."))
		ws.onclose = () => {
			const gone = new AskSignError('The connection to Buzz dropped. Try again.')
			const wasReady = ready
			ready = false
			fail(gone)
			for (const s of subs.values()) s.onClosed?.('The connection to Buzz dropped.', true)
			if (wasReady && !closedByUs) options.onDrop?.()
		}
		ws.onmessage = (msg) => {
			let frame: unknown
			try {
				frame = JSON.parse(String(msg.data))
			} catch {
				return
			}
			if (!Array.isArray(frame)) return
			const [type, a, b, c] = frame as unknown[]
			if (type === 'AUTH' && typeof a === 'string') {
				clearTimeout(guard)
				signer
					.signEvent(authTemplate(url, a, now()))
					.then((event) => {
						authId = event.id
						// A relay that never answers the sign-in must not hang the panel.
						guard = setTimeout(
							() => fail(new AskSignError("The relay didn't answer your sign-in. Try again.")),
							OK_MS
						)
						send(['AUTH', event])
					})
					.catch(() =>
						fail(new AskSignError("The extension didn't sign you in. Nothing was sent."))
					)
			} else if (type === 'OK' && typeof a === 'string') {
				if (a === authId) {
					authId = null
					if (b === true) done()
					else fail(refusal(said(c)))
					return
				}
				const w = waiting.get(a)
				if (!w) return
				waiting.delete(a)
				if (b === true || /^duplicate:/.test(said(c))) w.ok()
				else w.fail(refusal(said(c)))
			} else if (type === 'EVENT' && typeof a === 'string' && isSigned(b)) {
				// A relay is trusted to route, not to vouch for who wrote what.
				if (verifyEvent(b as never)) subs.get(a)?.onEvent(b)
			} else if (type === 'CLOSED' && typeof a === 'string') {
				subs.get(a)?.onClosed?.(said(b) ? said(b) : 'Buzz closed the reply stream.', false)
				subs.delete(a)
			}
		}
	})
}

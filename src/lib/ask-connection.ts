// A long-lived relay connection for the Ask an agent panel (#246 step 3): one
// authenticated socket, opened on first use, with reply streams that survive a
// drop. When the socket dies the connection reconnects with a backoff and asks
// the relay again for every stream; a send after a drop opens a fresh socket
// and re-attaches the streams to it. Browser only, like ask-relay.ts.

import {
	type AskSigner,
	type AskSocket,
	type Filter,
	openAskSocket,
	type SocketFactory,
} from './ask-relay'
import { AskSignError } from './ask-sign'
import type { SignedEvent } from './nostr-browser'

/** A reply stream's health: live, or down with a sentence for the owner. */
export type ListenStatus = { live: true } | { live: false; why: string }

/** Reconnect delays, in ms; after the last one the owner is told to send again. */
export const RECONNECT_MS = [1_000, 2_000, 4_000, 8_000, 15_000]

type Sub = {
	filter: Filter
	onEvent: (e: SignedEvent) => void
	onStatus?: (s: ListenStatus) => void
	/** The socket this stream is attached to, and how to detach. */
	on: AskSocket | null
	off: (() => void) | null
}

export type AskConnection = {
	/** Publishes a signed event, connecting first; re-attaches reply streams to a fresh socket. */
	publish(event: SignedEvent): Promise<void>
	/**
	 * Streams matching events and keeps doing so across drops. Events can repeat
	 * after a reconnect; callers dedupe by id. Returns the way to stop.
	 */
	listen(
		filter: Filter,
		onEvent: (e: SignedEvent) => void,
		onStatus?: (s: ListenStatus) => void
	): Promise<() => void>
	close(): void
}

export function createAskConnection(
	url: string,
	signer: AskSigner,
	opts: { factory?: SocketFactory; delaysMs?: number[] } = {}
): AskConnection {
	const delays = opts.delaysMs ?? RECONNECT_MS
	const subs = new Set<Sub>()
	let socket: Promise<AskSocket> | null = null
	let timer: ReturnType<typeof setTimeout> | undefined
	let closed = false

	/** Points every stream at `s`, asking the relay again where it isn't already. */
	const attachAll = (s: AskSocket) => {
		for (const sub of subs) {
			if (sub.on === s) continue
			sub.off?.()
			sub.on = s
			sub.off = s.subscribe(sub.filter, sub.onEvent, (why) => {
				if (sub.on !== s) return
				sub.on = null
				sub.off = null
				sub.onStatus?.({ live: false, why })
			})
			sub.onStatus?.({ live: true })
		}
	}

	const reconnect = (attempt: number) => {
		if (closed || subs.size === 0) return
		const delay = delays[attempt]
		if (delay === undefined) {
			for (const sub of subs) {
				sub.onStatus?.({
					live: false,
					why: 'Lost the connection to Buzz. Send again to reconnect.',
				})
			}
			return
		}
		timer = setTimeout(() => {
			connect().then(attachAll, () => reconnect(attempt + 1))
		}, delay)
	}

	const connect = (): Promise<AskSocket> => {
		if (closed) return Promise.reject(new AskSignError('The connection is closed.'))
		if (socket) return socket
		const next: Promise<AskSocket> = openAskSocket(url, signer, opts.factory, {
			onDrop: () => {
				// The cached socket is dead: drop it so the next use opens a new one.
				if (socket === next) socket = null
				for (const sub of subs) {
					sub.on = null
					sub.off = null
					sub.onStatus?.({ live: false, why: 'The connection to Buzz dropped. Reconnecting…' })
				}
				reconnect(0)
			},
		})
		// A failed connection is retried on the next use.
		next.catch(() => {
			if (socket === next) socket = null
		})
		socket = next
		return next
	}

	return {
		async publish(event) {
			const s = await connect()
			attachAll(s)
			try {
				await s.publish(event)
			} catch (e) {
				// A dead socket is dropped so the next try opens a fresh one.
				if (!s.isOpen()) {
					if (socket) void socket.then((x) => x.close()).catch(() => {})
					socket = null
				}
				throw e
			}
		},
		async listen(filter, onEvent, onStatus) {
			const sub: Sub = { filter, onEvent, onStatus, on: null, off: null }
			subs.add(sub)
			try {
				attachAll(await connect())
			} catch (e) {
				subs.delete(sub)
				throw e
			}
			return () => {
				subs.delete(sub)
				sub.off?.()
				sub.on = null
				sub.off = null
			}
		},
		close() {
			closed = true
			clearTimeout(timer)
			subs.clear()
			const s = socket
			socket = null
			void s?.then((x) => x.close()).catch(() => {})
		},
	}
}

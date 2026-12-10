import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAskConnection } from './ask-connection'
import type { SocketLike } from './ask-relay'
import { messageTemplate } from './ask-sign'
import type { EventTemplate } from './channel-admin'
import type { SignedEvent } from './nostr-browser'

const sk = generateSecretKey()
const signer = {
	signEvent: async (t: EventTemplate) => finalizeEvent(t, sk) as unknown as SignedEvent,
}

class FakeSocket implements SocketLike {
	readyState = 1
	sent: unknown[][] = []
	onopen: (() => void) | null = null
	onmessage: ((e: { data: unknown }) => void) | null = null
	onclose: (() => void) | null = null
	onerror: (() => void) | null = null
	send(data: string) {
		const frame = JSON.parse(data) as unknown[]
		this.sent.push(frame)
		if (frame[0] === 'AUTH') this.push(['OK', (frame[1] as { id: string }).id, true, ''])
		if (frame[0] === 'EVENT') this.push(['OK', (frame[1] as { id: string }).id, true, ''])
	}
	close() {
		this.readyState = 3
	}
	push(frame: unknown[]) {
		this.onmessage?.({ data: JSON.stringify(frame) })
	}
	/** The relay hangs up. */
	drop() {
		this.readyState = 3
		this.onclose?.()
	}
	reqs = () => this.sent.filter((f) => f[0] === 'REQ')
}

let sockets: FakeSocket[] = []
const factory = () => {
	const ws = new FakeSocket()
	sockets.push(ws)
	// A relay that wants a sign-in sends the challenge as soon as it is open.
	queueMicrotask(() => {
		ws.onopen?.()
		ws.push(['AUTH', 'challenge'])
	})
	return ws
}

const filter = { kinds: [9], '#e': ['a'.repeat(64)] }

beforeEach(() => {
	sockets = []
	vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('createAskConnection', () => {
	it('subscribes once connected', async () => {
		const conn = createAskConnection('wss://r', signer, { factory })
		await conn.listen(filter, () => {})
		expect(sockets).toHaveLength(1)
		expect(sockets[0]?.reqs()).toHaveLength(1)
		conn.close()
	})

	it('reconnects after a drop and asks for the same reply stream again', async () => {
		const status = vi.fn()
		const seen = vi.fn()
		const conn = createAskConnection('wss://r', signer, { factory, delaysMs: [1000] })
		await conn.listen(filter, seen, status)

		sockets[0]?.drop()
		expect(status).toHaveBeenLastCalledWith({
			live: false,
			why: expect.stringContaining('dropped'),
		})

		await vi.advanceTimersByTimeAsync(1100)
		expect(sockets).toHaveLength(2)
		const req = sockets[1]?.reqs()[0] as unknown[]
		expect(req?.[2]).toEqual(filter)
		expect(status).toHaveBeenLastCalledWith({ live: true })

		// A reply on the new socket reaches the same listener.
		const reply = finalizeEvent({ kind: 9, created_at: 5, tags: [], content: 'back' }, sk)
		sockets[1]?.push(['EVENT', req?.[1], reply])
		expect(seen).toHaveBeenCalledTimes(1)
		conn.close()
	})

	it('keeps trying, then says to send again', async () => {
		const status = vi.fn()
		let calls = 0
		const flaky = () => {
			calls++
			const ws = new FakeSocket()
			sockets.push(ws)
			// The first connection works; every later one never opens.
			if (calls === 1) {
				queueMicrotask(() => {
					ws.onopen?.()
					ws.push(['AUTH', 'c'])
				})
			} else {
				queueMicrotask(() => ws.onerror?.())
			}
			return ws
		}
		const conn = createAskConnection('wss://r', signer, { factory: flaky, delaysMs: [100, 100] })
		await conn.listen(filter, () => {}, status)
		sockets[0]?.drop()
		await vi.advanceTimersByTimeAsync(1000)
		expect(status).toHaveBeenLastCalledWith({
			live: false,
			why: expect.stringContaining('Send again'),
		})
		conn.close()
	})

	it('a send after a drop opens a fresh socket and re-attaches the stream', async () => {
		const status = vi.fn()
		const conn = createAskConnection('wss://r', signer, { factory, delaysMs: [] })
		await conn.listen(filter, () => {}, status)
		sockets[0]?.drop()
		// No automatic retries are left, so only the send can bring it back.
		await vi.advanceTimersByTimeAsync(100)
		expect(sockets).toHaveLength(1)

		const event = (await signer.signEvent(
			messageTemplate({ channel: 'c1', text: 'follow-up', now: 1 })
		)) as SignedEvent
		await conn.publish(event)
		expect(sockets).toHaveLength(2)
		expect(sockets[1]?.reqs()).toHaveLength(1)
		expect(status).toHaveBeenLastCalledWith({ live: true })
		conn.close()
	})

	it('does not reconnect after close, and a stopped stream stays stopped', async () => {
		const conn = createAskConnection('wss://r', signer, { factory, delaysMs: [100] })
		const stop = await conn.listen(filter, () => {})
		stop()
		sockets[0]?.drop()
		await vi.advanceTimersByTimeAsync(500)
		expect(sockets).toHaveLength(1)
		conn.close()
	})
})

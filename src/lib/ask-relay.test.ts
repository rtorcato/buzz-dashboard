import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { describe, expect, it, vi } from 'vitest'
import { openAskSocket, type SocketLike } from './ask-relay'
import { AskSignError, messageTemplate } from './ask-sign'
import type { EventTemplate } from './channel-admin'
import type { SignedEvent } from './nostr-browser'

const sk = generateSecretKey()
const pub = getPublicKey(sk)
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
		this.sent.push(JSON.parse(data))
		this.onSend?.(this.sent.at(-1) as unknown[])
	}
	onSend?: (frame: unknown[]) => void
	close() {
		this.readyState = 3
	}
	push(frame: unknown[]) {
		this.onmessage?.({ data: JSON.stringify(frame) })
	}
}

const open = async (relayAuth = true) => {
	const ws = new FakeSocket()
	ws.onSend = (f) => {
		if (f[0] === 'AUTH') ws.push(['OK', (f[1] as { id: string }).id, true, ''])
	}
	const p = openAskSocket('wss://relay.example', signer, () => ws)
	ws.onopen?.()
	if (relayAuth) ws.push(['AUTH', 'challenge-1'])
	return { ws, socket: await p }
}

describe('openAskSocket', () => {
	it('answers the AUTH challenge with a signed kind 22242', async () => {
		const { ws } = await open()
		const auth = ws.sent.find((f) => f[0] === 'AUTH')?.[1] as SignedEvent
		expect(auth.kind).toBe(22242)
		expect(auth.pubkey).toBe(pub)
		expect(auth.tags).toContainEqual(['challenge', 'challenge-1'])
		expect(auth.tags).toContainEqual(['relay', 'wss://relay.example'])
	})

	it('rejects when the relay refuses the sign-in', async () => {
		const ws = new FakeSocket()
		ws.onSend = (f) => {
			if (f[0] === 'AUTH') ws.push(['OK', (f[1] as { id: string }).id, false, 'restricted: nope'])
		}
		const p = openAskSocket('wss://relay.example', signer, () => ws)
		ws.onopen?.()
		ws.push(['AUTH', 'c'])
		await expect(p).rejects.toBeInstanceOf(AskSignError)
	})

	it('rejects with a plain sentence when the socket errors', async () => {
		const ws = new FakeSocket()
		const p = openAskSocket('wss://relay.example', signer, () => ws)
		ws.onerror?.()
		await expect(p).rejects.toThrow(/Can't reach/)
	})

	it('publishes an event and resolves on OK', async () => {
		const { ws, socket } = await open()
		const event = (await signer.signEvent(
			messageTemplate({ channel: 'c1', text: 'hi', now: 1 })
		)) as SignedEvent
		const done = socket.publish(event)
		expect(ws.sent.at(-1)).toEqual(['EVENT', JSON.parse(JSON.stringify(event))])
		ws.push(['OK', event.id, true, ''])
		await expect(done).resolves.toBeUndefined()
	})

	it('counts a duplicate as accepted and shows a refusal as the relay said it', async () => {
		const { ws, socket } = await open()
		const a = (await signer.signEvent(
			messageTemplate({ channel: 'c1', text: 'a', now: 1 })
		)) as SignedEvent
		const b = (await signer.signEvent(
			messageTemplate({ channel: 'c1', text: 'b', now: 2 })
		)) as SignedEvent
		const dup = socket.publish(a)
		ws.push(['OK', a.id, false, 'duplicate: already have it'])
		await expect(dup).resolves.toBeUndefined()
		const no = socket.publish(b)
		ws.push(['OK', b.id, false, 'restricted: only members can post in this channel'])
		await expect(no).rejects.toThrow('only members can post in this channel')
	})

	it('refuses to publish a kind the panel may not sign', async () => {
		const { socket } = await open()
		const bad = (await signer.signEvent({
			kind: 9002,
			created_at: 1,
			tags: [],
			content: '',
		})) as SignedEvent
		await expect(socket.publish(bad)).rejects.toBeInstanceOf(AskSignError)
	})

	it('delivers verified events and drops forged ones', async () => {
		const { ws, socket } = await open()
		const seen = vi.fn()
		socket.subscribe({ kinds: [9] }, seen)
		const req = ws.sent.find((f) => f[0] === 'REQ') as unknown[]
		const subId = req[1] as string
		const good = finalizeEvent({ kind: 9, created_at: 5, tags: [], content: 'reply' }, sk)
		ws.push(['EVENT', subId, good])
		ws.push(['EVENT', subId, { ...good, content: 'tampered' }])
		expect(seen).toHaveBeenCalledTimes(1)
		expect(seen.mock.calls[0]?.[0].content).toBe('reply')
	})

	it('sends CLOSE when a subscription stops', async () => {
		const { ws, socket } = await open()
		const stop = socket.subscribe({ kinds: [9] }, () => {})
		const subId = (ws.sent.find((f) => f[0] === 'REQ') as unknown[])[1]
		stop()
		expect(ws.sent.at(-1)).toEqual(['CLOSE', subId])
	})

	it('proceeds without a sign-in when the relay sends no challenge', async () => {
		vi.useFakeTimers()
		const ws = new FakeSocket()
		const p = openAskSocket('wss://relay.example', signer, () => ws)
		ws.onopen?.()
		await vi.advanceTimersByTimeAsync(5000)
		await expect(p).resolves.toBeDefined()
		vi.useRealTimers()
	})

	it('gives up when the relay never answers the sign-in', async () => {
		vi.useFakeTimers()
		const ws = new FakeSocket()
		const p = openAskSocket('wss://relay.example', signer, () => ws)
		const caught = p.catch((e) => e)
		ws.onopen?.()
		ws.push(['AUTH', 'c'])
		await vi.advanceTimersByTimeAsync(11_000)
		expect(await caught).toMatchObject({ message: expect.stringContaining('sign-in') })
		expect(ws.readyState).toBe(3)
		vi.useRealTimers()
	})

	it('gives up when the connection never opens', async () => {
		vi.useFakeTimers()
		const ws = new FakeSocket()
		const p = openAskSocket('wss://relay.example', signer, () => ws)
		const caught = p.catch((e) => e)
		await vi.advanceTimersByTimeAsync(11_000)
		expect(await caught).toBeInstanceOf(AskSignError)
		vi.useRealTimers()
	})

	it('reports a drop once, and not a close it asked for', async () => {
		const onDrop = vi.fn()
		const ws = new FakeSocket()
		ws.onSend = (f) => {
			if (f[0] === 'AUTH') ws.push(['OK', (f[1] as { id: string }).id, true, ''])
		}
		const p = openAskSocket('wss://relay.example', signer, () => ws, { onDrop })
		ws.onopen?.()
		ws.push(['AUTH', 'c'])
		const socket = await p
		expect(socket.isOpen()).toBe(true)
		ws.readyState = 3
		ws.onclose?.()
		expect(onDrop).toHaveBeenCalledTimes(1)
		expect(socket.isOpen()).toBe(false)

		const ws2 = new FakeSocket()
		ws2.onSend = (f) => {
			if (f[0] === 'AUTH') ws2.push(['OK', (f[1] as { id: string }).id, true, ''])
		}
		const onDrop2 = vi.fn()
		const p2 = openAskSocket('wss://relay.example', signer, () => ws2, { onDrop: onDrop2 })
		ws2.onopen?.()
		ws2.push(['AUTH', 'c'])
		const s2 = await p2
		s2.close()
		ws2.onclose?.()
		expect(onDrop2).not.toHaveBeenCalled()
	})
})

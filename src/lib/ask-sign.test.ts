import { describe, expect, it } from 'vitest'
import {
	ALLOWED_KINDS,
	AskSignError,
	assertAllowedKind,
	authTemplate,
	channelIdFor,
	MENTIONS_MAX,
	messageTemplate,
	replyFilter,
} from './ask-sign'

const hex = (c: string) => c.repeat(64)
const base = { channel: 'chan-1', text: 'hello', now: 100 }

describe('messageTemplate', () => {
	it('builds a kind 9 with the channel and one p tag per mention', () => {
		const t = messageTemplate({ ...base, mentions: [hex('a'), hex('b'), hex('a')] })
		expect(t).toEqual({
			kind: 9,
			created_at: 100,
			tags: [
				['h', 'chan-1'],
				['p', hex('a')],
				['p', hex('b')],
			],
			content: 'hello',
		})
	})

	it('marks a reply to the root with one reply e tag', () => {
		const t = messageTemplate({ ...base, thread: { root: hex('c') } })
		expect(t.tags).toContainEqual(['e', hex('c'), '', 'reply'])
		expect(t.tags.filter((x) => x[0] === 'e')).toHaveLength(1)
	})

	it('marks a reply to a reply with root and reply tags', () => {
		const t = messageTemplate({ ...base, thread: { root: hex('c'), parent: hex('d') } })
		expect(t.tags).toContainEqual(['e', hex('c'), '', 'root'])
		expect(t.tags).toContainEqual(['e', hex('d'), '', 'reply'])
	})

	it('treats a parent equal to the root as a reply to the root', () => {
		const t = messageTemplate({ ...base, thread: { root: hex('c'), parent: hex('c') } })
		expect(t.tags.filter((x) => x[0] === 'e')).toEqual([['e', hex('c'), '', 'reply']])
	})

	it('refuses an empty message, a long one and a bad channel', () => {
		expect(() => messageTemplate({ ...base, text: '  ' })).toThrow(AskSignError)
		expect(() => messageTemplate({ ...base, text: 'x'.repeat(64 * 1024 + 1) })).toThrow(/too long/)
		expect(() => messageTemplate({ ...base, channel: 'no spaces allowed' })).toThrow(AskSignError)
	})

	it('counts the cap in bytes, not characters', () => {
		expect(() => messageTemplate({ ...base, text: '€'.repeat(30_000) })).toThrow(/too long/)
	})

	it('refuses too many mentions and keys that are not hex', () => {
		const many = Array.from({ length: MENTIONS_MAX + 1 }, (_, i) =>
			i.toString(16).padStart(64, '0')
		)
		expect(() => messageTemplate({ ...base, mentions: many })).toThrow(/at most/)
		expect(() => messageTemplate({ ...base, mentions: ['npub1abc'] })).toThrow(AskSignError)
		expect(() => messageTemplate({ ...base, thread: { root: 'zz' } })).toThrow(AskSignError)
	})
})

describe('allowed kinds', () => {
	it('allows only messages and the relay AUTH', () => {
		expect([...ALLOWED_KINDS].sort((a, b) => a - b)).toEqual([9, 22242])
		for (const k of [0, 1, 5, 9000, 9002, 9007, 30078, 31337, 44200]) {
			expect(() => assertAllowedKind(k)).toThrow(AskSignError)
		}
	})

	it('every template the module builds is an allowed kind', () => {
		expect(ALLOWED_KINDS).toContain(messageTemplate(base).kind)
		expect(ALLOWED_KINDS).toContain(authTemplate('wss://r', 'c', 1).kind)
	})
})

describe('authTemplate and replyFilter', () => {
	it('answers a challenge with relay and challenge tags', () => {
		expect(authTemplate('wss://r.example', 'abc', 5)).toEqual({
			kind: 22242,
			created_at: 5,
			tags: [
				['relay', 'wss://r.example'],
				['challenge', 'abc'],
			],
			content: '',
		})
	})

	it('filters replies to one thread in one channel', () => {
		expect(replyFilter('chan-1', hex('c'), 1000)).toEqual({
			kinds: [9],
			'#h': ['chan-1'],
			'#e': [hex('c')],
			// Five minutes early, so a browser clock running ahead hides nothing.
			since: 700,
		})
		expect(replyFilter('chan-1', hex('c'), 50).since).toBe(0)
	})
})

describe('channelIdFor', () => {
	it('finds the id by name', () => {
		expect(channelIdFor({ 'id-1': 'general', 'id-2': 'dev' }, 'dev')).toBe('id-2')
		expect(channelIdFor({ 'id-1': 'general' }, 'nope')).toBeNull()
	})
})

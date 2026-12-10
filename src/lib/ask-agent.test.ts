import { describe, expect, it } from 'vitest'
import {
	type AskAgent,
	type AskContext,
	alternatives,
	composeMessage,
	defaultChannel,
	lastSeenLabel,
	mergeThread,
	orderAgents,
	parseStoredThread,
	suggestedAgents,
	suggestions,
	threadFresh,
	threadKey,
} from './ask-agent'

const agent = (
	name: string,
	presence: AskAgent['presence'],
	home: string | null = null
): AskAgent => ({
	name,
	picture: null,
	presence,
	lastSeenAt: null,
	home,
})
const ctx: AskContext = {
	repo: 'rtorcato/buzz-dashboard',
	number: 12,
	kind: 'pr',
	title: 'Add thing',
	url: 'https://github.com/rtorcato/buzz-dashboard/pull/12',
}

describe('orderAgents', () => {
	it('puts linked people first, then online before offline, then by name', () => {
		const all = [
			agent('Zed', 'online'),
			agent('Amy', 'offline'),
			agent('Bob', 'online'),
			agent('Cy', 'busy'),
		]
		expect(orderAgents(all, ['amy']).map((a) => a.name)).toEqual(['Amy', 'Bob', 'Cy', 'Zed'])
	})
})

describe('suggestedAgents', () => {
	it('keeps the suggested order and drops unknown names', () => {
		const all = [agent('Amy', 'online'), agent('Bob', 'online')]
		expect(suggestedAgents(all, ['Bob', 'Nobody', 'amy']).map((a) => a.name)).toEqual([
			'Bob',
			'Amy',
		])
	})
})

describe('alternatives', () => {
	it('offers other online agents only', () => {
		const all = [
			agent('A', 'offline'),
			agent('B', 'online'),
			agent('C', 'busy'),
			agent('D', 'online'),
		]
		expect(alternatives(all, 'A').map((a) => a.name)).toEqual(['B', 'D'])
		expect(alternatives(all, 'B').map((a) => a.name)).toEqual(['D'])
	})
})

describe('defaultChannel', () => {
	it('uses the repo channel when there is one', () => {
		expect(
			defaultChannel(['general', 'buzz-dashboard'], ctx, agent('A', 'online', 'general'))
		).toBe('buzz-dashboard')
	})
	it('falls back to the agent home channel', () => {
		expect(defaultChannel(['general'], ctx, agent('A', 'online', 'general'))).toBe('general')
		expect(defaultChannel(['general'], null, agent('A', 'online', 'ops'))).toBe('ops')
	})
	it('is null with nothing to go on', () => {
		expect(defaultChannel([], null, null)).toBeNull()
	})
})

describe('composeMessage', () => {
	it('mentions the agent and appends the item link', () => {
		expect(composeMessage({ agent: 'Jazz', text: ' Is it safe? ', context: ctx })).toBe(
			`@Jazz Is it safe?\n\n${ctx.url}`
		)
	})
	it('works without a chip', () => {
		expect(composeMessage({ agent: 'Jazz', text: 'Hi', context: null })).toBe('@Jazz Hi')
	})
})

describe('suggestions', () => {
	it('depends on what is attached', () => {
		expect(suggestions(null)).toHaveLength(2)
		expect(suggestions(ctx)[0]).toMatch(/merge/)
	})
})

describe('lastSeenLabel', () => {
	it('reads in minutes, hours and days', () => {
		expect(lastSeenLabel(null, 100)).toBe('not seen this week')
		expect(lastSeenLabel(0, 600)).toBe('10 min ago')
		expect(lastSeenLabel(0, 7200)).toBe('2 h ago')
		expect(lastSeenLabel(0, 172800)).toBe('2 d ago')
	})
})

describe('thread helpers', () => {
	const m = (id: string, at: number, from: 'you' | 'agent' = 'agent') => ({
		id,
		at,
		from,
		text: id,
	})

	it('merges by id, oldest first', () => {
		let t = mergeThread([], m('b', 2))
		t = mergeThread(t, m('a', 1, 'you'))
		t = mergeThread(t, m('b', 2))
		expect(t.map((x) => x.id)).toEqual(['a', 'b'])
	})

	it('keys a thread by item and agent, case-insensitively', () => {
		expect(threadKey(null, 'Jazz')).toBe('ask-thread:none:jazz')
	})

	it('parses a stored thread and refuses anything else', () => {
		const ok = {
			root: 'a'.repeat(64),
			channelId: 'c1',
			channel: 'dev',
			agent: 'Jazz',
			at: 100,
			text: 'hi',
		}
		expect(parseStoredThread(JSON.stringify(ok))).toEqual(ok)
		expect(parseStoredThread(JSON.stringify({ ...ok, root: 'nope' }))).toBeNull()
		expect(parseStoredThread('not json')).toBeNull()
		expect(parseStoredThread(null)).toBeNull()
	})

	it('drops threads older than a week', () => {
		const t = { root: 'a'.repeat(64), channelId: 'c', channel: 'c', agent: 'x', at: 0, text: '' }
		expect(threadFresh(t, 86_400)).toBe(true)
		expect(threadFresh(t, 8 * 86_400)).toBe(false)
	})
})

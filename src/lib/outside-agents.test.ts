import { describe, expect, it } from 'vitest'
import {
	buildOutsideAgents,
	type OutsideAgentRow,
	outsideAgentHref,
	outsideHealth,
	outsideNeeds,
	pickSource,
	sourceCounts,
} from './outside-agents'

const NOW = 1_800_000_000
const row = (over: Partial<OutsideAgentRow> = {}): OutsideAgentRow => ({
	platform: 'claude-code',
	agentId: 'a1',
	name: 'Builder',
	events: 10,
	last: NOW - 60,
	lastKind: 'turn',
	lastTitle: 'Finished a turn',
	hourTurns: 5,
	hourFailed: 0,
	failedSince: null,
	...over,
})

describe('outsideHealth', () => {
	it('is healthy with an event in the last hour', () => {
		expect(outsideHealth(row(), NOW)).toBe('healthy')
	})
	it('is idle after an hour and quiet after a day', () => {
		expect(outsideHealth(row({ last: NOW - 2 * 3600 }), NOW)).toBe('idle')
		expect(outsideHealth(row({ last: NOW - 25 * 3600 }), NOW)).toBe('quiet')
	})
	it('is failing past 25% failed turns with at least three failures', () => {
		expect(outsideHealth(row({ hourTurns: 3, hourFailed: 3 }), NOW)).toBe('failing')
		// Two failures in a quiet hour is not enough.
		expect(outsideHealth(row({ hourTurns: 0, hourFailed: 2 }), NOW)).toBe('healthy')
		// A low rate is healthy however many failures.
		expect(outsideHealth(row({ hourTurns: 40, hourFailed: 3 }), NOW)).toBe('healthy')
	})
	it('is silent when the newest event is a claim and it has gone quiet', () => {
		const claimed = { lastKind: 'claimed' }
		expect(outsideHealth(row({ ...claimed, last: NOW - 5 * 3600 }), NOW)).toBe('silent')
		expect(outsideHealth(row({ ...claimed, last: NOW - 3600 }), NOW)).toBe('healthy')
	})
	it('keeps a silent claim silent past a day, not quiet', () => {
		expect(outsideHealth(row({ lastKind: 'claimed', last: NOW - 30 * 3600 }), NOW)).toBe('silent')
	})
})

describe('buildOutsideAgents', () => {
	it('sorts failing first, then newest', () => {
		const out = buildOutsideAgents(
			[
				row({ agentId: 'q', last: NOW - 30 * 3600 }),
				row({ agentId: 'h', last: NOW - 10 }),
				row({ agentId: 'f', hourTurns: 1, hourFailed: 4 }),
			],
			NOW
		)
		expect(out.map((a) => a.agentId)).toEqual(['f', 'h', 'q'])
	})
})

describe('sourceCounts and pickSource', () => {
	const sources = sourceCounts(3, [
		{ platform: 'codex' },
		{ platform: 'claude-code' },
		{ platform: 'claude-code' },
	])
	it('lists Buzz first, then platforms by count', () => {
		expect(sources.map((s) => [s.platform, s.count])).toEqual([
			['buzz', 3],
			['claude-code', 2],
			['codex', 1],
		])
	})
	it('accepts only a listed source', () => {
		expect(pickSource('codex', sources)).toBe('codex')
		expect(pickSource('nope', sources)).toBeNull()
		expect(pickSource(['codex'], sources)).toBeNull()
	})
})

describe('outsideNeeds', () => {
	it('lists failing and silent agents only', () => {
		const agents = buildOutsideAgents(
			[
				row({ agentId: 'f', name: 'Fails', hourTurns: 1, hourFailed: 4, failedSince: NOW - 600 }),
				row({ agentId: 's', name: 'Stalled', lastKind: 'claimed', last: NOW - 6 * 3600 }),
				row({ agentId: 'ok' }),
			],
			NOW
		)
		const needs = outsideNeeds(agents, NOW)
		expect(needs.map((n) => [n.kind, n.name])).toEqual([
			['failing', 'Fails'],
			['silent', 'Stalled'],
		])
		expect(needs[0]?.detail).toBe('4 of 5 turns failed in the last hour')
		expect(needs[0]?.since).toBe(NOW - 600)
		expect(needs[1]?.title).toBe('Stalled has been quiet for 6h')
	})
})

describe('outsideAgentHref', () => {
	it('encodes a user-supplied id', () => {
		expect(outsideAgentHref('claude-code', 'a/b c?')).toBe('/agents/claude-code/a%2Fb%20c%3F')
	})
})

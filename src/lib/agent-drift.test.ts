import { describe, expect, it, vi } from 'vitest'
import { defined } from './test-helpers'

vi.mock('server-only', () => ({}))

const { parseStatusFeed } = await import('./status-feed')
const { agentHosts, detectDrift, driftKinds, hostsFor, multiHostRows } = await import(
	'./agent-drift'
)

const feed = (host: string, state: string, model: string, prompt_hash: string) =>
	parseStatusFeed({
		version: 1,
		published_at: '2026-12-03T12:00:00Z',
		host,
		runtime: {
			abc: {
				state,
				since: '2026-12-03T10:00:00Z',
				last_turn: null,
				model,
				config: { runtime: 'goose', model, respond_to: 'owner', prompt_hash },
			},
		},
	}) as NonNullable<ReturnType<typeof parseStatusFeed>>

describe('parseStatusFeed config', () => {
	it('reads host and config, and drops anything else', () => {
		const f = parseStatusFeed({
			version: 1,
			published_at: '2026-12-03T12:00:00Z',
			host: 'm4',
			runtime: {
				abc: {
					state: 'running',
					since: '2026-12-03T10:00:00Z',
					config: { model: 'm', prompt_hash: 'h', env: { KEY: 'secret' } },
				},
			},
		})
		expect(f?.host).toBe('m4')
		expect(defined(f?.runtime['abc']).config).toEqual({
			runtime: null,
			model: 'm',
			respondTo: null,
			promptHash: 'h',
		})
	})
})

describe('detectDrift', () => {
	it('is empty for one host', () => {
		expect(detectDrift([feed('m4', 'running', 'a', 'h1')])).toEqual([])
	})
	it('flags differing prompt and model', () => {
		const d = detectDrift([feed('m4', 'running', 'a', 'h1'), feed('m1', 'stopped', 'b', 'h2')])
		expect(d).toHaveLength(1)
		expect(defined(d[0]).kinds).toEqual(['prompt', 'model'])
	})
	it('flags running on two hosts', () => {
		const d = detectDrift([feed('m4', 'running', 'a', 'h1'), feed('m1', 'running', 'a', 'h1')])
		expect(defined(d[0]).kinds).toEqual(['multi-host'])
	})
	it('is clean when hosts match and one is stopped', () => {
		expect(
			detectDrift([feed('m4', 'running', 'a', 'h1'), feed('m1', 'stopped', 'a', 'h1')])
		).toEqual([])
	})
})

describe('offline hosts', () => {
	const hf = (f: ReturnType<typeof feed>, stale = false) => ({
		feed: f,
		stale,
	})
	it('a stale host file is offline, not drifted', () => {
		const hosts = hostsFor(
			[hf(feed('m4', 'running', 'a', 'h1')), hf(feed('m1', 'running', 'b', 'h2'), true)],
			['abc']
		)
		expect(hosts.map((h) => h.offline)).toEqual([true, false])
		expect(driftKinds(hosts)).toEqual([])
	})
})

describe('multiHostRows', () => {
	const agents = [{ name: 'Atlas', pubkeys: ['abc'] }]
	it('makes one row for an agent running on two hosts', () => {
		const rows = multiHostRows(
			agentHosts(agents, [
				{ feed: feed('m4', 'running', 'a', 'h1'), stale: false },
				{ feed: feed('m1', 'running', 'a', 'h1'), stale: false },
			])
		)
		expect(rows).toHaveLength(1)
		expect(defined(rows[0]).title).toBe('Atlas is running on 2 hosts')
		expect(defined(rows[0]).detail).toContain('m1 and m4')
	})
	it('leaves prompt and model drift off Needs you', () => {
		expect(
			multiHostRows(
				agentHosts(agents, [
					{ feed: feed('m4', 'running', 'a', 'h1'), stale: false },
					{ feed: feed('m1', 'stopped', 'b', 'h2'), stale: false },
				])
			)
		).toEqual([])
	})
	it('skips an offline second host', () => {
		expect(
			multiHostRows(
				agentHosts(agents, [
					{ feed: feed('m4', 'running', 'a', 'h1'), stale: false },
					{ feed: feed('m1', 'running', 'a', 'h1'), stale: true },
				])
			)
		).toEqual([])
	})
})

describe('multiHostRows offline', () => {
	it('counts only online running hosts', () => {
		const rows = multiHostRows(
			agentHosts(
				[{ name: 'Atlas', pubkeys: ['abc'] }],
				[
					{ feed: feed('a', 'running', 'x', 'h'), stale: false },
					{ feed: feed('b', 'running', 'x', 'h'), stale: false },
					{ feed: feed('c', 'running', 'x', 'h'), stale: true },
				]
			)
		)
		expect(defined(rows[0]).title).toBe('Atlas is running on 2 hosts')
	})
})

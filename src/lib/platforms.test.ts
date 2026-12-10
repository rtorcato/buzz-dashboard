import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GUIDED_SNIPPET_PLATFORMS } from './connect-snippets'
import { PLATFORM_RE } from './event-ingest'
import {
	CATEGORY_CHIPS,
	customPlatformError,
	PLATFORM_COUNT,
	PLATFORMS,
	pickerGroups,
	platformLogo,
	platformName,
} from './platforms'

// #208: the picker's catalog and grouping.

describe('catalog', () => {
	it('lists the 36 rows on the v3 boards', () => {
		expect(PLATFORM_COUNT).toBe(36)
	})
	it('has unique, valid platform keys', () => {
		const keys = PLATFORMS.map((x) => x.key)
		expect(new Set(keys).size).toBe(keys.length)
		for (const k of keys) expect(PLATFORM_RE.test(k)).toBe(true)
	})
	it('bundles every logo locally', () => {
		for (const x of PLATFORMS) {
			const logo = platformLogo(x.key)
			expect(logo, x.key).not.toBeNull()
			expect(logo?.src.startsWith('/platform-logos/')).toBe(true)
			expect(existsSync(join(process.cwd(), 'public', logo?.src ?? 'missing'))).toBe(true)
		}
	})
	it('draws the dark Lobe marks in white', () => {
		expect(platformLogo('goose')?.invert).toBe(true)
		expect(platformLogo('openai-agents')?.invert).toBe(true)
		expect(platformLogo('claude-code')?.invert).toBe(false)
	})
	it('names custom platforms by their key', () => {
		expect(platformName('claude-code')).toBe('Claude Code')
		expect(platformName('nightly-cron')).toBe('nightly-cron')
		expect(platformLogo('nightly-cron')).toBeNull()
	})
})

describe('pickerGroups', () => {
	const base = { query: '', category: null, tokens: [], buzzConnected: true }
	it('puts Connected first, with Buzz and platforms that have a token', () => {
		const g = pickerGroups({
			...base,
			tokens: [{ platform: 'claude-code', agents: 2 }, { platform: 'nightly-cron' }],
		})
		expect(g[0]?.label).toBe('Connected')
		expect(g[0]?.rows.map((r) => r.key)).toEqual(['buzz', 'claude-code', 'nightly-cron'])
		expect(g[0]?.rows[1]).toMatchObject({ token: true, agents: 2 })
		// A connected platform leaves its category.
		const coding = g.find((x) => x.label === 'Coding agents')
		expect(coding?.rows.some((r) => r.key === 'claude-code')).toBe(false)
	})
	it('shows every platform once across the groups', () => {
		const g = pickerGroups(base)
		const keys = g.flatMap((x) => x.rows.map((r) => r.key))
		expect(keys.length).toBe(PLATFORM_COUNT - 1) // minus "Something else"
		expect(new Set(keys).size).toBe(keys.length)
	})
	it('searches name, method and key, any case', () => {
		const g = pickerGroups({ ...base, query: 'LANG' })
		expect(g.flatMap((x) => x.rows.map((r) => r.key))).toEqual(['langchain'])
		const m = pickerGroups({ ...base, query: 'notify command' })
		expect(m.flatMap((x) => x.rows.map((r) => r.key))).toEqual(['codex'])
	})
	it('filters by category chip', () => {
		const chip = CATEGORY_CHIPS.find((c) => c.label === 'CI and CD')
		const g = pickerGroups({ ...base, category: chip?.group ?? null })
		expect(g.map((x) => x.label)).toEqual(['CI and CD'])
		expect(g[0]?.rows).toHaveLength(5)
	})
})

describe('customPlatformError', () => {
	it('accepts a fresh lowercase name', () => {
		expect(customPlatformError('nightly-cron', [])).toBeNull()
	})
	it('rejects empty, malformed, buzz and taken names', () => {
		expect(customPlatformError('  ', [])).toMatch(/Enter/)
		expect(customPlatformError('Nightly Cron', [])).toMatch(/Lowercase/)
		expect(customPlatformError('buzz', [])).toMatch(/relay/)
		expect(customPlatformError('codex', ['codex'])).toMatch(/already/)
	})
})

describe('guided tier', () => {
	it('tags only the platforms snippetsFor has a ready-made tab for', () => {
		const guided = PLATFORMS.filter((x) => x.tier === 'guided').map((x) => x.key)
		expect(guided.sort()).toEqual([...GUIDED_SNIPPET_PLATFORMS].sort())
		expect(guided.sort()).toEqual([
			'claude-code',
			'codex',
			'cursor',
			'gemini-cli',
			'github-actions',
			'node',
			'python',
			'shell',
		])
	})
})

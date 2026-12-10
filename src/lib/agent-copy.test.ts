import { describe, expect, it } from 'vitest'
import {
	changesText,
	copyAllText,
	desktopRows,
	driftBadge,
	lineCount,
	shortSha,
} from './agent-copy'
import type { AgentView } from './agent-export'

const agent = (over: Partial<AgentView> = {}): AgentView => ({
	id: 'id',
	slug: 'ironhide',
	name: 'Ironhide',
	role: 'Infra coder',
	about: 'Infra coder for the homelab.',
	personaLine: null,
	instructions: 'You are Ironhide.\nTake work only from Prime.',
	defaultModel: 'sonnet',
	runtime: 'goose',
	homeChannelId: null,
	projectId: null,
	project: null,
	avatarSha256: null,
	avatarPath: null,
	revision: 1,
	archivedAt: null,
	createdAt: '2026-12-01T00:00:00.000Z',
	updatedAt: '2026-12-01T00:00:00.000Z',
	identities: [],
	...over,
})

describe('desktopRows', () => {
	it('lists Name, About, Model and Instructions in Desktop order', () => {
		expect(desktopRows(agent()).map((r) => r.key)).toEqual([
			'name',
			'about',
			'model',
			'instructions',
		])
	})
	it('skips empty and blank fields but always keeps the name', () => {
		const rows = desktopRows(agent({ about: null, defaultModel: '  ', instructions: '' }))
		expect(rows.map((r) => r.key)).toEqual(['name'])
	})
	it('marks multi-line values', () => {
		const rows = desktopRows(agent())
		expect(rows.find((r) => r.key === 'instructions')?.multiline).toBe(true)
		expect(rows.find((r) => r.key === 'about')?.multiline).toBe(false)
	})
	it('copies values untouched, with no key or runtime fields', () => {
		const text = copyAllText(desktopRows(agent()))
		expect(text).toContain('Name: Ironhide')
		expect(text).toContain('Instructions: You are Ironhide.\nTake work only from Prime.')
		expect(text).not.toMatch(/nsec|runtime|goose/i)
	})
})

describe('changesText', () => {
	const a = { name: 'Bumble', about: 'Coder on the dashboard.' }
	it('copies the record value for each differing field', () => {
		const out = changesText(a, [
			{ field: 'about', record: a.about, relay: 'Coder.' },
			{ field: 'name', record: 'Bumble', relay: 'Bumblebee' },
		])
		expect(out).toBe('About: Coder on the dashboard.\n\nName: Bumble')
	})
	it('points the avatar at Download PNG instead of pasting a hash', () => {
		const out = changesText(a, [{ field: 'picture', record: 'abc', relay: 'https://x/y.png' }])
		expect(out).toMatch(/Download PNG/)
		expect(out).not.toContain('abc')
	})
	it('is empty when nothing differs', () => {
		expect(changesText(a, [])).toBe('')
	})
})

describe('small helpers', () => {
	it('counts lines', () => {
		expect(lineCount('')).toBe(0)
		expect(lineCount('a\nb\nc')).toBe(3)
	})
	it('labels the badge', () => {
		expect(driftBadge([])).toBe('In sync')
		expect(
			driftBadge([
				{ field: 'name', record: 'a', relay: 'b' },
				{ field: 'about', record: 'a', relay: 'b' },
			])
		).toBe('Out of sync · 2')
	})
	it('shortens a hash', () => {
		expect(shortSha('4e1c9a07aaaa')).toBe('4e1c…')
		expect(shortSha(null)).toBe('none')
	})
})

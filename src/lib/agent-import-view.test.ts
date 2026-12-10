import { describe, expect, it } from 'vitest'
import type { ImportItem } from './agent-import'
import { importCounts, importGroups, selectable } from './agent-import-view'

const item = (name: string, status: ImportItem['status']): ImportItem => ({
	pubkey: name.padEnd(64, '0'),
	name,
	picture: null,
	hasAbout: true,
	status,
	slug: null,
	diff: [],
	reason: null,
})

const items = [
	item('Blaster', 'new'),
	item('agent', 'new'),
	item('Bumble', 'differs'),
	item('Prime', 'up_to_date'),
	item('Jazz', 'up_to_date'),
	item('Ghost', 'collision'),
	item('Old', 'archived'),
]

describe('import dialog helpers', () => {
	it('lets only New and Differs rows be ticked', () => {
		expect(items.filter(selectable).map((i) => i.name)).toEqual(['Blaster', 'agent', 'Bumble'])
	})

	it('counts each status, with both held-back kinds together', () => {
		expect(importCounts(items)).toEqual({ all: 7, new: 2, differs: 1, upToDate: 2, held: 2 })
	})

	it('groups rows for the list sections', () => {
		const g = importGroups(items)
		expect(g.new.map((i) => i.name)).toEqual(['Blaster', 'agent'])
		expect(g.differs.map((i) => i.name)).toEqual(['Bumble'])
		expect(g.same.map((i) => i.name)).toEqual(['Prime', 'Jazz'])
		expect(g.held.map((i) => i.name)).toEqual(['Ghost', 'Old'])
	})

	it('has nothing to import once everything is up to date', () => {
		const same = [item('Prime', 'up_to_date')]
		expect(same.filter(selectable)).toEqual([])
		expect(importCounts(same).new + importCounts(same).differs).toBe(0)
	})
})

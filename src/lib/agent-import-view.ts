import type { ImportItem, ImportOutcome } from './agent-import'

// The pure half of the import dialog (#226): grouping, counts and what can be
// ticked. Types come from agent-import (server-only, so type imports only).

export type { ImportItem, ImportOutcome }

/** New and Differs rows can be ticked; Up to date and held-back rows can't. */
export const selectable = (i: ImportItem) => i.status === 'new' || i.status === 'differs'

const held = (i: ImportItem) => i.status === 'collision' || i.status === 'archived'

export type ImportCounts = {
	all: number
	new: number
	differs: number
	upToDate: number
	held: number
}

export const importCounts = (items: ImportItem[]): ImportCounts => ({
	all: items.length,
	new: items.filter((i) => i.status === 'new').length,
	differs: items.filter((i) => i.status === 'differs').length,
	upToDate: items.filter((i) => i.status === 'up_to_date').length,
	held: items.filter(held).length,
})

export type ImportGroups = {
	new: ImportItem[]
	differs: ImportItem[]
	same: ImportItem[]
	held: ImportItem[]
}

export const importGroups = (items: ImportItem[]): ImportGroups => ({
	new: items.filter((i) => i.status === 'new'),
	differs: items.filter((i) => i.status === 'differs'),
	same: items.filter((i) => i.status === 'up_to_date'),
	held: items.filter(held),
})

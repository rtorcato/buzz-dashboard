import type { AgentView } from './agent-export'
import type { DriftField, FieldDiff } from './agent-sync'

// What the Copy to… dialog and the drift card put on the clipboard (#225).
// Pure, so it tests without a browser. Nothing here reads a key or token: the
// fields come from the record, and Buzz Desktop makes and holds the agent's key.

export type CopyRow = {
	key: 'name' | 'about' | 'model' | 'instructions'
	label: string
	/** Exactly what is copied. */
	value: string
	/** Longer than one line: the dialog shows a one-line preview and a line count. */
	multiline: boolean
}

/** The fields Buzz Desktop's New agent form takes, skipping empty ones. */
export function desktopRows(a: AgentView): CopyRow[] {
	const rows: CopyRow[] = [{ key: 'name', label: 'Name', value: a.name, multiline: false }]
	const add = (key: CopyRow['key'], label: string, value: string | null) => {
		if (value && value.trim() !== '') {
			rows.push({ key, label, value, multiline: value.includes('\n') })
		}
	}
	add('about', 'About', a.about)
	add('model', 'Model', a.defaultModel)
	add('instructions', 'Instructions', a.instructions)
	return rows
}

/** Every row as one block: "Name: …", one blank line between fields. */
export const copyAllText = (rows: CopyRow[]): string =>
	rows.map((r) => `${r.label}: ${r.value}`).join('\n\n')

export const lineCount = (s: string): number => (s === '' ? 0 : s.split('\n').length)

/** The record's file name for the avatar download. */
export const avatarFileName = (a: Pick<AgentView, 'slug'>): string => `${a.slug}.png`

const FIELD_LABEL: Record<DriftField, string> = { name: 'Name', about: 'About', picture: 'Avatar' }
export const fieldLabel = (f: DriftField): string => FIELD_LABEL[f]

/**
 * What "Copy changes" copies: the record's value for each field that differs.
 * The avatar can't go on the clipboard as text, so it is a pointer to Download PNG.
 */
export function changesText(a: Pick<AgentView, 'name' | 'about'>, drift: FieldDiff[]): string {
	const lines: string[] = []
	for (const d of drift) {
		if (d.field === 'name') lines.push(`Name: ${a.name}`)
		else if (d.field === 'about') lines.push(`About: ${a.about ?? ''}`)
		else lines.push('Avatar: upload the PNG from Copy to… (Download PNG)')
	}
	return lines.join('\n\n')
}

/** "Out of sync · 2" for the hero badge. */
export const driftBadge = (drift: FieldDiff[]): string =>
	drift.length > 0 ? `Out of sync · ${drift.length}` : 'In sync'

/** "ironhide-4e1c" style short form of a hash, for the diff table. */
export const shortSha = (sha: string | null): string => (sha ? `${sha.slice(0, 4)}…` : 'none')

import type { AgentView } from './agent-export'
import { agentSlugFor, RESERVED_AGENT_SLUGS } from './agent-record-schema'

// The New agent and Edit record form (#224): values, validation and the signed
// bodies. Pure, so it tests without a browser. Limits mirror the registry's
// (agent-record-schema.ts); the server stays the backstop.

export const LIMITS = {
	name: 64,
	role: 120,
	about: 4000,
	personaLine: 200,
	instructions: 32000,
	defaultModel: 128,
	runtime: 32,
	homeChannelId: 128,
} as const

export type FormValues = {
	name: string
	role: string
	about: string
	personaLine: string
	instructions: string
	defaultModel: string
	runtime: string
	homeChannelId: string
	projectId: string
	avatarSha256: string
}

export const EMPTY_VALUES: FormValues = {
	name: '',
	role: '',
	about: '',
	personaLine: '',
	instructions: '',
	defaultModel: '',
	runtime: '',
	homeChannelId: '',
	projectId: '',
	avatarSha256: '',
}

export const valuesFromAgent = (a: AgentView): FormValues => ({
	name: a.name,
	role: a.role ?? '',
	about: a.about ?? '',
	personaLine: a.personaLine ?? '',
	instructions: a.instructions ?? '',
	defaultModel: a.defaultModel ?? '',
	runtime: a.runtime ?? '',
	homeChannelId: a.homeChannelId ?? '',
	projectId: a.projectId ?? '',
	avatarSha256: a.avatarSha256 ?? '',
})

/** The labels the changed-field dot and the unsaved bar use, in form order. */
export const LABELS: Record<keyof FormValues, string> = {
	avatarSha256: 'Avatar',
	name: 'Name',
	role: 'Role',
	about: 'About',
	personaLine: 'Signature line',
	defaultModel: 'Model',
	runtime: 'Runtime',
	homeChannelId: 'Home channel',
	projectId: 'Project',
	instructions: 'Instructions',
}

/** The wire name of each field (agent-record-schema.ts). */
const WIRE: Record<keyof FormValues, string> = {
	name: 'name',
	role: 'role',
	about: 'about',
	personaLine: 'persona_line',
	instructions: 'instructions',
	defaultModel: 'default_model',
	runtime: 'runtime',
	homeChannelId: 'home_channel_id',
	projectId: 'project_id',
	avatarSha256: 'avatar_sha256',
}

// Instructions keep their whitespace; everything else is trimmed like the schema does.
const clean = (key: keyof FormValues, v: string) => (key === 'instructions' ? v : v.trim())

export const changedFields = (initial: FormValues, now: FormValues): (keyof FormValues)[] =>
	(Object.keys(LABELS) as (keyof FormValues)[]).filter(
		(k) => clean(k, initial[k]) !== clean(k, now[k])
	)

export type FormErrors = Partial<Record<keyof FormValues, string>>

const RUNTIME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

export function validate(v: FormValues): FormErrors {
	const e: FormErrors = {}
	if (!v.name.trim()) e.name = 'Give the agent a name.'
	else if (v.name.trim().length > LIMITS.name) e.name = `At most ${LIMITS.name} characters.`
	else if (RESERVED_AGENT_SLUGS.has(agentSlugFor(v.name))) e.name = 'That name is reserved.'
	for (const k of [
		'role',
		'about',
		'personaLine',
		'instructions',
		'defaultModel',
		'homeChannelId',
	] as const) {
		if (clean(k, v[k]).length > LIMITS[k]) e[k] = `At most ${LIMITS[k]} characters.`
	}
	if (v.runtime.trim() && !RUNTIME_RE.test(v.runtime.trim())) {
		e.runtime = 'Lowercase letters, digits and dashes.'
	}
	return e
}

const wireValue = (key: keyof FormValues, v: string): string | null => clean(key, v) || null

/** The `set` of a create: the name, plus every field that has a value. */
export function createBody(v: FormValues, note?: string) {
	const set: Record<string, string | null> = { name: v.name.trim() }
	for (const k of Object.keys(LABELS) as (keyof FormValues)[]) {
		if (k === 'name') continue
		const w = wireValue(k, v[k])
		if (w !== null) set[WIRE[k]] = w
	}
	return { ...(note ? { note } : {}), set }
}

/** The `set` of an edit: only the fields that changed; an emptied one becomes null. */
export function patchBody(initial: FormValues, v: FormValues, baseRevision: number, note?: string) {
	const set: Record<string, string | null> = {}
	for (const k of changedFields(initial, v)) {
		set[WIRE[k]] = k === 'name' ? v.name.trim() : wireValue(k, v[k])
	}
	return { base_revision: baseRevision, ...(note ? { note } : {}), set }
}

/** What the page link will be, for the Name hint. */
export const slugPreview = (name: string) => (name.trim() ? agentSlugFor(name) : '')

/** The line count under Instructions. */
export const lineCount = (text: string) => (text ? text.split('\n').length : 0)

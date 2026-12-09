// Exporting one agent record (#221). Built from an explicit allowlist: a field
// added to the record later does not reach an export until it is listed here,
// and nothing here reads a key, token or credential.

export type AgentIdentityView = {
	platform: string
	externalId: string
	linkedAt: string
	/** Null while the link is live. */
	retiredAt: string | null
}

export type AgentView = {
	id: string
	slug: string
	name: string
	role: string | null
	about: string | null
	personaLine: string | null
	/** Left out of list rows, which would otherwise carry up to 32,000 characters each. */
	instructions: string | null
	defaultModel: string | null
	runtime: string | null
	homeChannelId: string | null
	projectId: string | null
	/** The linked project's slug. */
	project: string | null
	avatarSha256: string | null
	/** Where the owner fetches the avatar from; the bytes are never in a record. */
	avatarPath: string | null
	revision: number
	archivedAt: string | null
	createdAt: string
	updatedAt: string
	identities: AgentIdentityView[]
}

export type AgentExport = {
	slug: string
	name: string
	role: string | null
	about: string | null
	persona_line: string | null
	instructions: string | null
	default_model: string | null
	runtime: string | null
	home_channel_id: string | null
	project: string | null
	avatar_sha256: string | null
	avatar_path: string | null
	revision: number
	created_at: string
	updated_at: string
	archived_at: string | null
	identities: { platform: string; external_id: string }[]
}

export const EXPORT_FIELDS = [
	'slug',
	'name',
	'role',
	'about',
	'persona_line',
	'instructions',
	'default_model',
	'runtime',
	'home_channel_id',
	'project',
	'avatar_sha256',
	'avatar_path',
	'revision',
	'created_at',
	'updated_at',
	'archived_at',
	'identities',
] as const satisfies readonly (keyof AgentExport)[]

/** The path an avatar is served from, or null for an agent without one. */
export const avatarPathFor = (sha256: string | null): string | null =>
	sha256 ? `/api/agents/avatars/${sha256}.png` : null

/** The record's exportable fields, and no others. Live identities only. */
export function toExport(a: AgentView): AgentExport {
	return {
		slug: a.slug,
		name: a.name,
		role: a.role,
		about: a.about,
		persona_line: a.personaLine,
		instructions: a.instructions,
		default_model: a.defaultModel,
		runtime: a.runtime,
		home_channel_id: a.homeChannelId,
		project: a.project,
		avatar_sha256: a.avatarSha256,
		avatar_path: a.avatarPath,
		revision: a.revision,
		created_at: a.createdAt,
		updated_at: a.updatedAt,
		archived_at: a.archivedAt,
		identities: a.identities
			.filter((i) => i.retiredAt === null)
			.map((i) => ({ platform: i.platform, external_id: i.externalId })),
	}
}

/** The export as pretty JSON. */
export const exportJson = (a: AgentView): string => `${JSON.stringify(toExport(a), null, 2)}\n`

const line = (label: string, value: string | number | null): string[] =>
	value === null || value === '' ? [] : [`- **${label}:** ${value}`]

/** The export as Markdown: a summary list, then About and Instructions. */
export function exportMarkdown(a: AgentView): string {
	const e = toExport(a)
	const out: string[] = [`# ${e.name}`, '']
	if (e.persona_line) out.push(`> ${e.persona_line}`, '')
	out.push(
		...line('Slug', e.slug),
		...line('Role', e.role),
		...line('Runtime', e.runtime),
		...line('Default model', e.default_model),
		...line('Home channel', e.home_channel_id),
		...line('Project', e.project),
		...line('Avatar', e.avatar_path),
		...line('Revision', e.revision),
		...line('Created', e.created_at),
		...line('Updated', e.updated_at),
		...line('Archived', e.archived_at)
	)
	for (const i of e.identities) out.push(`- **Identity (${i.platform}):** ${i.external_id}`)
	if (e.about) out.push('', '## About', '', e.about)
	if (e.instructions) out.push('', '## Instructions', '', e.instructions)
	return `${out.join('\n')}\n`
}

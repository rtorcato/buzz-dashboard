import { z } from 'zod'
import { HEX64_RE, PLATFORM_RE } from './history-schema'

// The agent registry's write bodies and pure helpers (#221). The limits mirror
// the CHECK constraints on the `agents` table (drizzle/0009_agents.sql); the
// database stays the backstop, these give the owner a clear 400 first.

export const AGENT_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/
export const AGENT_RUNTIME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

/**
 * Slugs no agent may take: `avatars` is a static route beside `[slug]`, so an
 * agent of that slug would be shadowed by it.
 */
export const RESERVED_AGENT_SLUGS: ReadonlySet<string> = new Set([
	'avatars',
	'new',
	'links',
	'import',
])

/** The body cap for agent writes: `instructions` alone may be 32,000 characters. */
export const AGENT_WRITE_MAX_BYTES = 200_000

const text = (max: number) => z.string().trim().max(max)

const AgentFields = z.object({
	name: z.string().trim().min(1).max(64),
	role: text(120).nullable(),
	about: text(4000).nullable(),
	persona_line: text(200).nullable(),
	// Not trimmed: leading indentation and trailing newlines are the author's.
	instructions: z.string().max(32000).nullable(),
	default_model: text(128).nullable(),
	runtime: z
		.string()
		.regex(AGENT_RUNTIME_RE, 'runtime is lowercase letters, digits and dashes')
		.nullable(),
	home_channel_id: text(128).nullable(),
	project_id: z.uuid().nullable(),
	avatar_sha256: z.string().regex(HEX64_RE, 'avatar_sha256 is a 64-character hash').nullable(),
})

const Note = z.string().trim().max(500).optional()

/** The body of a signed agent create; the slug is derived from the name. */
export const NewAgentSchema = z
	.object({
		note: Note,
		set: AgentFields.partial().required({ name: true }).strict(),
	})
	.strict()
export type NewAgent = z.infer<typeof NewAgentSchema>

/** The body of a signed agent edit; `archived` archives or unarchives. */
export const AgentPatchSchema = z
	.object({
		base_revision: z.number().int().min(0),
		note: Note,
		set: AgentFields.extend({ archived: z.boolean() }).partial().strict().default({}),
	})
	.strict()
export type AgentPatch = z.infer<typeof AgentPatchSchema>

/**
 * The body of a signed link or unlink of an outside agent to a Buzz agent
 * (#207). `base_revision` is the Buzz agent's record revision; 0 when it has no
 * record yet, in which case `name` (from the relay profile) names the new one.
 */
export const AgentLinkSchema = z
	.object({
		action: z.enum(['link', 'unlink']),
		buzz_pubkey: z.string().regex(HEX64_RE, 'buzz_pubkey is a 64-character hex key'),
		platform: z
			.string()
			.regex(PLATFORM_RE, 'platform is lowercase letters, digits and dashes')
			.refine((p) => p !== 'buzz', 'a Buzz agent cannot be linked to another Buzz agent'),
		external_id: z
			.string()
			.regex(/^[\x21-\x7e]{1,128}$/, 'external_id is 1-128 printable characters'),
		base_revision: z.number().int().min(0),
		name: z.string().trim().min(1).max(64).optional(),
		note: Note,
	})
	.strict()
export type AgentLink = z.infer<typeof AgentLinkSchema>

/** A slug from an agent's name: lowercase, dashes, a letter or digit first. */
export function agentSlugFor(name: string, room = 0): string {
	const s = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 63 - room)
		.replace(/-+$/, '')
	return s || 'agent'
}

/**
 * The first free slug for `name`: the plain one, then -2, -3 and so on. A taken
 * or reserved slug is skipped.
 */
export function pickAgentSlug(name: string, taken: ReadonlySet<string>): string {
	const free = (s: string) => !taken.has(s) && !RESERVED_AGENT_SLUGS.has(s)
	const plain = agentSlugFor(name)
	if (free(plain)) return plain
	for (let n = 2; ; n++) {
		const suffix = `-${n}`
		const candidate = `${agentSlugFor(name, suffix.length)}${suffix}`
		if (free(candidate)) return candidate
	}
}

/** The limits an imported relay profile must meet to become a record. */
export const AgentFieldsSchemaLimits = z.object({
	name: z.string().trim().min(1, 'it has no name').max(64, 'its name is over 64 characters'),
	about: text(4000).nullable(),
})

import { z } from 'zod'
import {
	AGENT_SLUG_RE,
	AVATAR_MAX_BYTES,
	AVATAR_SIZE_PX,
	HEX64_RE,
	PLATFORM_RE,
} from './history-schema'

// The agent registry (#217): the pure parts, so they test without a database.
// The zod schemas mirror the CHECKs in migration 0009, so a bad value is
// refused with a message before it reaches Postgres. The database still
// enforces every rule on its own.

const optionalText = (max: number) => z.string().max(max).nullable().optional()

/** The editable fields of an agent record. */
export const AgentFieldsSchema = z.object({
	slug: z.string().regex(AGENT_SLUG_RE, 'lowercase letters, digits and dashes, at most 63'),
	name: z.string().min(1).max(64),
	role: optionalText(120),
	about: optionalText(4000),
	personaLine: optionalText(200),
	instructions: optionalText(32000),
	defaultModel: optionalText(128),
	runtime: z.string().regex(PLATFORM_RE).nullable().optional(),
	homeChannelId: optionalText(128),
	projectId: z.uuid().nullable().optional(),
	avatarSha256: z.string().regex(HEX64_RE).nullable().optional(),
})
export type AgentFields = z.infer<typeof AgentFieldsSchema>

/** One identity on one platform. Buzz links hold the hex pubkey, never an npub. */
export const PlatformLinkSchema = z
	.object({
		platform: z.string().regex(PLATFORM_RE),
		externalId: z.string().regex(/^[\x21-\x7e]{1,128}$/),
	})
	.refine((l) => l.platform !== 'buzz' || HEX64_RE.test(l.externalId), {
		message: 'a buzz link is the hex pubkey, not an npub',
		path: ['externalId'],
	})
export type PlatformLink = z.infer<typeof PlatformLinkSchema>

/** What `synced` holds: the platform profile last confirmed in sync. */
export const SyncedProfileSchema = z.object({
	name: z.string().optional(),
	about: z.string().optional(),
	picture_url: z.string().optional(),
	avatar_sha256: z.string().regex(HEX64_RE).nullable().optional(),
})

/** An avatar row as stored: a 512x512 PNG of at most 1 MiB. */
export const AvatarMetaSchema = z.object({
	sha256: z.string().regex(HEX64_RE),
	byteSize: z.number().int().positive().max(AVATAR_MAX_BYTES),
	width: z.literal(AVATAR_SIZE_PX),
	height: z.literal(AVATAR_SIZE_PX),
})

/** A URL-safe slug from an agent's name: "Alpha Trion" → "alpha-trion". */
export function agentRecordSlug(name: string): string {
	const slug = name
		.normalize('NFKD')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 63)
		.replace(/-+$/, '')
	return slug === '' ? 'agent' : slug
}

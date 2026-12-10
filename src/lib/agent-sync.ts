import { z } from 'zod'
import type { AgentSyncedProfile } from './history-schema'
import { HEX64_RE } from './history-schema'

// Drift between an agent record and its Buzz profile (#222). Pure, so it tests
// without a database or a relay. The dashboard never signs kind-0, so "in
// sync" means the owner copied the record into Buzz Desktop, then pressed
// Mark as synced; `synced` remembers what the relay looked like then.

/** The fields of a relay profile (kind-0) the record is compared with. */
export type RelayProfile = {
	name: string
	about: string
	/** The profile's `picture` URL as published, or null. */
	picture: string | null
}

export type DriftField = 'name' | 'about' | 'picture'

export type FieldDiff = {
	field: DriftField
	/** The record's value; for a picture, its avatar hash. */
	record: string | null
	/** The relay's value; for a picture, its URL. */
	relay: string | null
}

/** The record fields drift looks at. */
export type DriftRecord = { name: string; about: string | null; avatarSha256: string | null }

const norm = (s: string | null | undefined) => (s ?? '').trim()

/**
 * The fields where the relay profile and the record differ.
 * - name, about: the record against the relay's current kind-0.
 * - picture: Desktop re-uploads under its own URL, so hashes can't be compared.
 *   Out of sync when the relay's URL changed since the last sync, or the
 *   record's avatar changed since then.
 */
export function profileDrift(
	record: DriftRecord,
	synced: AgentSyncedProfile | null,
	relay: RelayProfile
): FieldDiff[] {
	const out: FieldDiff[] = []
	if (norm(record.name) !== norm(relay.name)) {
		out.push({ field: 'name', record: record.name, relay: relay.name })
	}
	if (norm(record.about) !== norm(relay.about)) {
		out.push({ field: 'about', record: record.about, relay: relay.about })
	}
	const urlMoved = (relay.picture ?? null) !== (synced?.picture_url ?? null)
	const avatarMoved = (record.avatarSha256 ?? null) !== (synced?.avatar_sha256 ?? null)
	if (urlMoved || avatarMoved) {
		out.push({ field: 'picture', record: record.avatarSha256, relay: relay.picture })
	}
	return out
}

/** The snapshot to store as `synced` for a relay profile. */
export function syncedSnapshot(
	relay: RelayProfile,
	avatarSha256: string | null
): AgentSyncedProfile {
	return {
		name: relay.name,
		about: relay.about,
		...(relay.picture ? { picture_url: relay.picture } : {}),
		avatar_sha256: avatarSha256,
	}
}

/** Whether a relay agent looks like the record: same name, same picture. */
export function matchHint(
	record: { name: string; avatarSha256: string | null },
	relay: { name: string },
	relayAvatarSha256: string | null
): { name: boolean; picture: boolean } {
	return {
		name: norm(record.name).toLowerCase() === norm(relay.name).toLowerCase(),
		picture: record.avatarSha256 !== null && record.avatarSha256 === relayAvatarSha256,
	}
}

const Note = z.string().trim().max(500).optional()
const Base = { base_revision: z.number().int().min(0), note: Note }

/** The body of a signed Buzz link action on an agent record. */
export const BuzzLinkActionSchema = z.discriminatedUnion('action', [
	z.object({
		action: z.literal('link'),
		pubkey: z.string().regex(HEX64_RE, 'pubkey is a 64-character hex key'),
		...Base,
	}),
	z.object({ action: z.literal('retire'), ...Base }),
	z.object({ action: z.literal('mark_synced'), ...Base }),
	z.object({
		action: z.literal('use_relay'),
		/** Which fields to take from the relay; all of them when left out. */
		fields: z
			.array(z.enum(['name', 'about', 'picture']))
			.min(1)
			.optional(),
		...Base,
	}),
])
export type BuzzLinkAction = z.infer<typeof BuzzLinkActionSchema>

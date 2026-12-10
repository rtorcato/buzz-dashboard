import { type FieldDiff, profileDrift, type RelayProfile } from './agent-sync'
import type { AgentSyncedProfile } from './history-schema'

// The pure half of the Agents list's registry data (#224).

export type RosterEntry = {
	slug: string
	name: string
	role: string | null
	avatarPath: string | null
	/** The live Buzz link's hex pubkey; null while the agent isn't on Buzz yet. */
	pubkey: string | null
	/** Fields that differ from the relay profile; null when drift can't be told. */
	drift: FieldDiff[] | null
}

type Rec = {
	slug: string
	name: string
	role: string | null
	about: string | null
	avatarSha256: string | null
	avatarPath: string | null
	agentId: string
}
type Link = { agentId: string; pubkey: string; synced: AgentSyncedProfile | null }

export function rosterEntries(
	records: Rec[],
	links: Link[],
	relay: (RelayProfile & { pubkey: string })[] | null
): RosterEntry[] {
	return records.map((r) => {
		const link = links.find((l) => l.agentId === r.agentId)
		const profile = link && relay?.find((p) => p.pubkey === link.pubkey)
		return {
			slug: r.slug,
			name: r.name,
			role: r.role,
			avatarPath: r.avatarPath,
			pubkey: link?.pubkey ?? null,
			drift:
				link && profile
					? profileDrift(
							{ name: r.name, about: r.about, avatarSha256: r.avatarSha256 },
							link.synced,
							profile
						)
					: null,
		}
	})
}

export type RosterCounts = { all: number; onBuzz: number; notOnBuzz: number; outOfSync: number }

export const rosterCounts = (entries: RosterEntry[]): RosterCounts => ({
	all: entries.length,
	onBuzz: entries.filter((e) => e.pubkey).length,
	notOnBuzz: entries.filter((e) => !e.pubkey).length,
	outOfSync: entries.filter((e) => (e.drift?.length ?? 0) > 0).length,
})

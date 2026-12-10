import 'server-only'

import { sql } from 'drizzle-orm'
import { avatarPathFor } from './agent-export'
import { listAgents } from './agent-records'
import { relayProfileSource } from './agent-relay-source'
import type { RosterEntry } from './agent-roster-pure'
import { rosterEntries } from './agent-roster-pure'
import { historyDb } from './history'
import type { AgentSyncedProfile } from './history-schema'
import { ownerReadGuard, registryHive } from './registry-route'

// The registry's side of the Agents list (#224): which records exist, which
// have a live Buzz link, and which of those differ from their relay profile.
// Best effort: a relay that can't be read leaves drift unknown, never an error.

type LinkRow = { agent_id: string; external_id: string; synced: AgentSyncedProfile | null }

export async function loadRoster(hive: string): Promise<RosterEntry[]> {
	const records = await listAgents(hive)
	if (records.length === 0) return []
	const db = historyDb()
	const links = (
		await db.execute(sql`
			SELECT agent_id, external_id, synced FROM agent_platform_links
			WHERE hive = ${hive} AND platform = 'buzz' AND retired_at IS NULL
		`)
	).rows as LinkRow[]
	const relay = await relayProfileSource()
		.agents()
		.catch(() => null)
	return rosterEntries(
		records.map((r) => ({
			slug: r.slug,
			name: r.name,
			role: r.role,
			about: r.about,
			avatarSha256: r.avatarSha256,
			avatarPath: avatarPathFor(r.avatarSha256),
			agentId: r.id,
		})),
		links.map((l) => ({ agentId: l.agent_id, pubkey: l.external_id, synced: l.synced })),
		relay
	)
}

/** The roster for the signed-in owner; null for anyone else or without a registry. */
export async function loadOwnerRoster(): Promise<RosterEntry[] | null> {
	const h = await registryHive()
	if ('response' in h) return null
	if (await ownerReadGuard()) return null
	return loadRoster(h.hive).catch((err) => {
		console.error('Agents roster:', err)
		return null
	})
}

import { FAIL_RATE, SILENT_AFTER_S } from './health'
import { platformName } from './platforms'

// Agents on any platform (#210, design #201). An agent outside Buzz is known
// only by what it POSTed to /api/events (#199): its identity is
// (platform, agentId), and everything here is derived from its stored events.
// Pure, so the pages and the tests share the rules.

/** One agent's stored ingest events, aggregated by the store query. */
export type OutsideAgentRow = {
	platform: string
	agentId: string
	/** The newest event's display name. */
	name: string
	/** Events in the window. */
	events: number
	/** Unix seconds of the newest event. */
	last: number
	lastKind: string
	lastTitle: string
	/** Turns and failed turns in the last hour. */
	hourTurns: number
	hourFailed: number
	/** The oldest of the failing hour's failed turns, or null. */
	failedSince: number | null
}

/** Healthy, Failing, Silent, Quiet and Idle: the same for every source. */
export type SourceHealth = 'failing' | 'silent' | 'healthy' | 'idle' | 'quiet'

export const QUIET_AFTER_S = 24 * 3600
const IDLE_AFTER_S = 3600
/** A floor so one failed turn in a quiet hour isn't "failing"; as health.ts. */
const FAIL_MIN = 3

export type OutsideAgent = OutsideAgentRow & { health: SourceHealth }

/** The health of one agent outside Buzz, from its own events. */
export function outsideHealth(r: OutsideAgentRow, now: number): SourceHealth {
	const turns = r.hourTurns + r.hourFailed
	if (r.hourFailed >= FAIL_MIN && r.hourFailed / turns > FAIL_RATE) return 'failing'
	const quietFor = now - r.last
	// A claim is the newest thing it did and it has gone quiet since.
	if (r.lastKind === 'claimed' && quietFor > SILENT_AFTER_S) return 'silent'
	if (quietFor > QUIET_AFTER_S) return 'quiet'
	if (quietFor > IDLE_AFTER_S) return 'idle'
	return 'healthy'
}

const ORDER: SourceHealth[] = ['failing', 'silent', 'healthy', 'idle', 'quiet']

/** Every outside agent with its health, failing first, then newest. */
export function buildOutsideAgents(rows: OutsideAgentRow[], now: number): OutsideAgent[] {
	return rows
		.map((r) => ({ ...r, health: outsideHealth(r, now) }))
		.sort((a, b) => ORDER.indexOf(a.health) - ORDER.indexOf(b.health) || b.last - a.last)
}

export const HEALTH_LABEL: Record<SourceHealth, string> = {
	failing: 'Failing',
	silent: 'Silent',
	healthy: 'Healthy',
	idle: 'Idle',
	quiet: 'Quiet',
}

/** The agent page's path; the id is user-supplied, so it is encoded. */
export const outsideAgentHref = (platform: string, agentId: string) =>
	`/agents/${encodeURIComponent(platform)}/${encodeURIComponent(agentId)}`

export type SourceCount = { platform: string; name: string; count: number }

/**
 * The "All sources" filter's counts: Buzz first, then the rest by count. A
 * platform with agents is listed even when Buzz has none.
 */
export function sourceCounts(buzzAgents: number, outside: { platform: string }[]): SourceCount[] {
	const by = new Map<string, number>()
	for (const a of outside) by.set(a.platform, (by.get(a.platform) ?? 0) + 1)
	const rest = [...by]
		.map(([platform, count]) => ({ platform, name: platformName(platform), count }))
		.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
	return [{ platform: 'buzz', name: 'Buzz', count: buzzAgents }, ...rest]
}

/** A picked platform from `?source=`; anything that isn't a known one is "all". */
export function pickSource(raw: unknown, known: SourceCount[]): string | null {
	return typeof raw === 'string' && known.some((s) => s.platform === raw) ? raw : null
}

/** What Needs you shows for an outside agent that is failing or silent. */
export type OutsideNeed = {
	kind: 'failing' | 'silent'
	platform: string
	agentId: string
	name: string
	title: string
	detail: string
	since: number
}

export function outsideNeeds(agents: OutsideAgent[], now: number): OutsideNeed[] {
	return agents.flatMap((a): OutsideNeed[] => {
		if (a.health === 'failing') {
			return [
				{
					kind: 'failing',
					platform: a.platform,
					agentId: a.agentId,
					name: a.name,
					title: `${a.name} is failing turns`,
					detail: `${a.hourFailed} of ${a.hourTurns + a.hourFailed} turns failed in the last hour`,
					since: a.failedSince ?? a.last,
				},
			]
		}
		if (a.health === 'silent') {
			const hours = Math.floor((now - a.last) / 3600)
			return [
				{
					kind: 'silent',
					platform: a.platform,
					agentId: a.agentId,
					name: a.name,
					title: `${a.name} has been quiet for ${hours}h`,
					detail: 'It holds a claim and has sent nothing since.',
					since: a.last,
				},
			]
		}
		return []
	})
}

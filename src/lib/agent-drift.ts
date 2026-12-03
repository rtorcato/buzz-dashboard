import type { NeedsYouRow } from './needs-you-rows'
import type { Runtime, StatusFeed } from './status-feed'

// Host and config drift per agent (#86), from one feed per host. Pure, so the
// Agents view, the agent page and the Needs-you row all read it.

export type DriftKind = 'prompt' | 'model' | 'multi-host'

/** One host's feed. A stale one is an offline host, never drift. */
export type HostFeed = { feed: StatusFeed; stale: boolean }

export type AgentHost = {
	host: string
	state: 'running' | 'stopped' | 'unknown'
	model: string | null
	promptHash: string | null
	runtime: string | null
	respondTo: string | null
	/** Unix seconds the agent entered `state` on this host. */
	since: number
	/** Unix seconds the host's feed was published. */
	publishedAt: number
	/** The host's feed is stale: it is offline, so it can't drift. */
	offline: boolean
}

export type AgentDrift = {
	pubkey: string
	hosts: AgentHost[]
	kinds: DriftKind[]
}

/** What the Agents view and the agent page show for one agent. */
export type AgentHosts = {
	/** Every host that reports the agent, online or not. */
	hosts: AgentHost[]
	kinds: DriftKind[]
}

/** The entry across an agent's identities: a running one, else the newest. */
function pick(r: Record<string, Runtime>, pubkeys: string[]) {
	return pubkeys
		.map((k) => r[k])
		.filter((x) => x !== undefined)
		.sort(
			(a, b) => Number(b.state === 'running') - Number(a.state === 'running') || b.since - a.since
		)[0]
}

/** The agent on every host that reports it, name order. */
export function hostsFor(feeds: HostFeed[], pubkeys: string[]): AgentHost[] {
	const out: AgentHost[] = []
	for (const { feed, stale } of feeds) {
		if (!feed.host) continue
		const r = pick(feed.runtime, pubkeys)
		if (!r) continue
		out.push({
			host: feed.host,
			state: r.state,
			model: r.config?.model ?? r.model,
			promptHash: r.config?.promptHash ?? null,
			runtime: r.config?.runtime ?? null,
			respondTo: r.config?.respondTo ?? null,
			since: r.since,
			publishedAt: feed.publishedAt,
			offline: stale,
		})
	}
	return out.sort((a, b) => a.host.localeCompare(b.host))
}

/** Two or more distinct reported values; unreported (null) ones don't count. */
export function differs(values: (string | null)[]) {
	return new Set(values.filter((v) => v !== null)).size > 1
}

/** Drift among the hosts that are online. A stale host file is offline. */
export function driftKinds(hosts: AgentHost[]): DriftKind[] {
	const online = hosts.filter((h) => !h.offline)
	if (online.length < 2) return []
	const kinds: DriftKind[] = []
	if (differs(online.map((h) => h.promptHash))) kinds.push('prompt')
	if (differs(online.map((h) => h.model))) kinds.push('model')
	if (online.filter((h) => h.state === 'running').length > 1) {
		kinds.push('multi-host')
	}
	return kinds
}

/** Agents seen on more than one host that differ or run on two at once. */
export function detectDrift(feeds: StatusFeed[]): AgentDrift[] {
	const hostFeeds = feeds.map((feed) => ({ feed, stale: false }))
	const pubkeys = new Set(feeds.flatMap((f) => Object.keys(f.runtime)))
	const out: AgentDrift[] = []
	for (const pubkey of pubkeys) {
		const hosts = hostsFor(hostFeeds, [pubkey])
		const kinds = driftKinds(hosts)
		if (kinds.length) out.push({ pubkey, hosts, kinds })
	}
	return out
}

/** Per agent name, the hosts it is on and how they differ. */
export function agentHosts(
	agents: { name: string; pubkeys: string[] }[],
	feeds: HostFeed[]
): Record<string, AgentHosts> {
	const out: Record<string, AgentHosts> = {}
	for (const a of agents) {
		const hosts = hostsFor(feeds, a.pubkeys)
		if (hosts.length) out[a.name] = { hosts, kinds: driftKinds(hosts) }
	}
	return out
}

export type HostSummary = { host: string; agents: number; offline: boolean }

/** The Hosts tile: each publishing host and how many agents it reports. */
export function hostSummary(
	feeds: HostFeed[],
	agentNames: Set<string>,
	byAgent: Record<string, AgentHosts>
): HostSummary[] {
	return feeds
		.filter((f) => f.feed.host)
		.map(({ feed, stale }) => {
			const host = feed.host as string
			const agents = [...agentNames].filter((n) =>
				byAgent[n]?.hosts.some((h) => h.host === host)
			).length
			return { host, agents, offline: stale }
		})
		.sort((a, b) => a.host.localeCompare(b.host))
}

/** "mac-studio and mac-mini", "a, b and c". */
export function joinHosts(hosts: string[]) {
	return hosts.length < 2
		? (hosts[0] ?? '')
		: `${hosts.slice(0, -1).join(', ')} and ${hosts.at(-1)}`
}

/**
 * One Needs-you row per agent running on two hosts at once. Prompt and model
 * drift show on the card only (#86).
 */
export function multiHostRows(byAgent: Record<string, AgentHosts>) {
	return Object.entries(byAgent)
		.filter(([, a]) => a.kinds.includes('multi-host'))
		.map(([name, a]) => {
			const running = a.hosts.filter((h) => h.state === 'running' && !h.offline)
			const at = new Date(Math.max(...running.map((h) => h.since)) * 1000).toISOString()
			return {
				kind: 'multihost',
				title: `${name} is running on ${running.length} hosts`,
				detail: `${joinHosts(running.map((h) => h.host))}. Stop one; both may reply to the same message.`,
				count: 1,
				since: at,
				items: [{ repo: null, agent: name, label: name, at }],
			} satisfies NeedsYouRow
		})
}

import type { Metadata } from 'next'
import { AgentsView } from '@/components/agents-view'
import { OutsideAgentGrid, SourceFilter } from '@/components/hub-sources'
import { agentHosts, hostSummary } from '@/lib/agent-drift'
import { loadOwnerRoster } from '@/lib/agent-roster'
import { type Runtimes, runtimeFor } from '@/lib/agents'
import { loadChannelMap } from '@/lib/channel-map'
import { unreadableByAgent } from '@/lib/channels'
import { loadHive } from '@/lib/hive'
import { pickSource, sourceCounts } from '@/lib/outside-agents'
import { loadOutsideAgents } from '@/lib/outside-data'
import { loadRequestScope } from '@/lib/project-data'
import { agentInScope } from '@/lib/project-scope'
import { loadHostFeeds, loadStatusFeed } from '@/lib/status-feed'

export const metadata: Metadata = { title: 'Agents · Hive' }

export default async function AgentsPage({ searchParams }: PageProps<'/agents'>) {
	const [
		{ hive },
		{ feed, stale },
		hostFeeds,
		{ map },
		{ scope, projects },
		outside,
		params,
		roster,
	] = await Promise.all([
		loadHive(),
		loadStatusFeed(),
		loadHostFeeds().catch(() => []),
		loadChannelMap(),
		searchParams.then(loadRequestScope),
		loadOutsideAgents(),
		searchParams,
		loadOwnerRoster(),
	])
	// The layout already shows the relay's Alert.
	if (!hive) return null
	// One card per rostered agent; a silent one gets the Quiet badge.
	// The cards don't show messages, so don't send them to the browser.
	const live = hive.agents
		// A picked project (#167) shows the agents assigned to it.
		.filter((a) => !scope || agentInScope(scope, a.name))
		.map((a) => ({ ...a, messages: [] }))
	// "Also in buzz-dashboard, repo-tooling": the project's agents' other homes.
	const alsoIn: Record<string, string[]> = scope
		? Object.fromEntries(
				live.flatMap((a) => {
					const other = projects
						.filter((p) => !scope.slugs.includes(p.slug) && p.agents.includes(a.name))
						.map((p) => p.name)
					return other.length ? [[a.name, other]] : []
				})
			)
		: {}
	const runtimes: Runtimes = {}
	for (const a of live) {
		const r = feed && runtimeFor(a, feed.runtime)
		if (r) runtimes[a.name] = r
	}
	const hosts = agentHosts(live, hostFeeds)
	const now = Math.floor(Date.now() / 1000)
	// #210: with agents outside Buzz, a source filter and a badge on every card.
	const sources = sourceCounts(live.length, outside)
	const multi = outside.length > 0
	const source = multi ? pickSource(params['source'], sources) : null
	const outsideShown = source ? outside.filter((a) => a.platform === source) : outside
	const buzz = (
		<AgentsView
			agents={live}
			now={now}
			showSource={multi}
			runtimes={runtimes}
			hosts={hosts}
			hostSummary={hostSummary(hostFeeds, new Set(live.map((a) => a.name)), hosts)}
			alsoIn={alsoIn}
			roster={roster}
			scoped={scope !== null}
			feed={feed && { publishedAt: feed.publishedAt, stale }}
			elsewhere={map ? unreadableByAgent(map.rows) : {}}
		/>
	)
	if (!multi) return buzz
	return (
		<div className="space-y-6">
			<SourceFilter sources={sources} current={source} />
			{source === null || source === 'buzz' ? buzz : null}
			{outsideShown.length > 0 && (
				<section className="space-y-3">
					<h2 className="text-lg font-semibold">Outside Buzz</h2>
					<OutsideAgentGrid agents={outsideShown} now={now} />
				</section>
			)}
		</div>
	)
}

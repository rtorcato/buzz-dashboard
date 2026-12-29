import { ArrowLeft, ExternalLink } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { HealthBadge } from '@/components/hub-sources'
import { PlatformLogo, SourceBadge } from '@/components/source-badge'
import { Card } from '@/components/ui/card'
import { formatAge } from '@/lib/age'
import { AGENT_ID_RE, PLATFORM_RE } from '@/lib/event-ingest'
import { historyEnabled, listEvents } from '@/lib/history'
import { loadOutsideAgents } from '@/lib/outside-data'
import { platformName } from '@/lib/platforms'

// The first segment is the platform. It is called `name` because Next allows one
// name per dynamic level, and the Buzz agent page sits there too (#274).
type Props = { params: Promise<{ name: string; agentId: string }> }

const safe = (raw: string) => {
	try {
		return decodeURIComponent(raw)
	} catch {
		return null
	}
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { agentId } = await params
	return { title: `${safe(agentId) ?? 'Agent'} · Hive` }
}

// #210, design #201: an agent outside Buzz. Everything on the page comes from
// the events the agent posted to /api/events.
export default async function OutsideAgentPage({ params }: Props) {
	const p = await params
	const platform = safe(p.name)
	const agentId = safe(p.agentId)
	if (!platform || !agentId || !PLATFORM_RE.test(platform) || !AGENT_ID_RE.test(agentId)) {
		notFound()
	}
	if (!historyEnabled()) notFound()
	const [outside, recent] = await Promise.all([
		loadOutsideAgents(),
		listEvents({ source: 'ingest', platforms: [platform], agentIds: [agentId], limit: 50 }),
	])
	const agent = outside.find((a) => a.platform === platform && a.agentId === agentId)
	if (!agent && recent.length === 0) notFound()
	const now = Math.floor(Date.now() / 1000)
	const name = agent?.name ?? recent[0]?.actor ?? agentId

	return (
		<div className="space-y-6">
			<Link
				href="/agents"
				className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft className="size-4" aria-hidden />
				Agents
			</Link>
			<div className="flex flex-wrap items-center gap-3">
				<div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-muted">
					<PlatformLogo platform={platform} className="size-6" />
				</div>
				<div className="mr-auto min-w-0">
					<h1 className="truncate text-2xl font-semibold">{name}</h1>
					<p className="flex items-center gap-2 text-sm text-muted-foreground">
						<SourceBadge platform={platform} />
						<span className="truncate font-mono text-xs">{agentId}</span>
					</p>
				</div>
				{agent && <HealthBadge health={agent.health} />}
			</div>

			{agent && (
				<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
					<Card className="gap-1 p-5">
						<p className="text-xs text-muted-foreground">Last event</p>
						<p className="text-lg font-semibold tabular-nums">
							{now - agent.last < 60 ? 'just now' : `${formatAge((now - agent.last) * 1000)} ago`}
						</p>
					</Card>
					<Card className="gap-1 p-5">
						<p className="text-xs text-muted-foreground">Events · 7d</p>
						<p className="text-lg font-semibold tabular-nums">
							{agent.events.toLocaleString('en-US')}
						</p>
					</Card>
					<Card className="gap-1 p-5">
						<p className="text-xs text-muted-foreground">Turns · last hour</p>
						<p className="text-lg font-semibold tabular-nums">
							{agent.hourTurns + agent.hourFailed}
						</p>
					</Card>
					<Card className="gap-1 p-5">
						<p className="text-xs text-muted-foreground">Failed turns · last hour</p>
						<p className="text-lg font-semibold tabular-nums">{agent.hourFailed}</p>
					</Card>
				</div>
			)}

			<Card className="gap-4 p-5">
				<div className="flex items-center gap-3">
					<h2 className="mr-auto font-semibold">Recent events</h2>
					<Link
						href={`/timeline?source=ingest&platform=${encodeURIComponent(platform)}&agent=${encodeURIComponent(name)}`}
						className="text-sm text-muted-foreground hover:text-foreground"
					>
						Open in Timeline
					</Link>
				</div>
				{recent.length === 0 ? (
					<p className="text-sm text-muted-foreground">
						No events from {platformName(platform)} in the history window.
					</p>
				) : (
					<ul className="divide-y">
						{recent.map((e) => (
							<li key={e.sourceId} className="flex items-start gap-3 py-2.5">
								<span className="mt-0.5 rounded-md border bg-muted px-1.5 py-0.5 font-mono text-xs">
									{e.kind}
								</span>
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm font-medium" title={e.title ?? ''}>
										{e.title}
									</p>
									{e.body && <p className="line-clamp-2 text-sm text-muted-foreground">{e.body}</p>}
								</div>
								{e.url && (
									<a
										href={e.url}
										target="_blank"
										rel="noreferrer noopener"
										aria-label="Open the event's link"
										className="text-muted-foreground hover:text-foreground"
									>
										<ExternalLink className="size-4" aria-hidden />
									</a>
								)}
								<time
									dateTime={e.at.toISOString()}
									className="shrink-0 text-xs text-muted-foreground tabular-nums"
								>
									{formatAge(now * 1000 - e.at.getTime())} ago
								</time>
							</li>
						))}
					</ul>
				)}
			</Card>
		</div>
	)
}

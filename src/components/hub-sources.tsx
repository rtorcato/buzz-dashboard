'use client'

import { CircleCheck, CircleOff, type LucideIcon, Moon, OctagonAlert, TimerOff } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { PlatformLogo, SourceBadge } from '@/components/source-badge'
import { Card } from '@/components/ui/card'
import { formatAge } from '@/lib/age'
import { formatUsd } from '@/lib/cost'
import {
	HEALTH_LABEL,
	type OutsideAgent,
	outsideAgentHref,
	type SourceCount,
	type SourceHealth,
} from '@/lib/outside-agents'

// The multi-source hub's shared pieces (#210, design #201): the All sources
// filter, the health badge and the card for an agent outside Buzz. Amber
// (warning) stays reserved for "waiting on you", so only Silent uses it.

const HEALTH: Record<SourceHealth, { icon: LucideIcon; tone: string }> = {
	healthy: { icon: CircleCheck, tone: 'border-success/25 bg-success/10 text-success' },
	failing: {
		icon: OctagonAlert,
		tone: 'border-destructive/25 bg-destructive/10 text-destructive',
	},
	silent: { icon: TimerOff, tone: 'border-warning/25 bg-warning/10 text-warning' },
	quiet: { icon: CircleOff, tone: 'border-transparent bg-muted text-muted-foreground' },
	idle: { icon: Moon, tone: 'border-transparent bg-muted text-muted-foreground' },
}

export function HealthBadge({ health }: { health: SourceHealth }) {
	const { icon: Icon, tone } = HEALTH[health]
	return (
		<span
			className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone}`}
		>
			<Icon className="size-3" aria-hidden />
			{HEALTH_LABEL[health]}
		</span>
	)
}

/**
 * "All sources" and one chip per source with its agent count. Each chip is a
 * link that sets `?source=`, so a filtered view is a shareable URL.
 */
export function SourceFilter({
	sources,
	current,
	label = 'agents',
}: {
	sources: SourceCount[]
	current: string | null
	label?: string
}) {
	const pathname = usePathname()
	const params = useSearchParams()
	const href = (platform: string | null) => {
		const next = new URLSearchParams(params)
		if (platform) next.set('source', platform)
		else next.delete('source')
		const qs = next.toString()
		return qs ? `${pathname}?${qs}` : pathname
	}
	const total = sources.reduce((n, s) => n + s.count, 0)
	const chip = (active: boolean) =>
		`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors max-md:h-11 ${
			active
				? 'border-foreground/30 bg-muted text-foreground'
				: 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
		}`
	return (
		<nav
			aria-label={`Filter ${label} by source`}
			className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible"
		>
			<Link
				href={href(null)}
				scroll={false}
				aria-current={current === null ? 'true' : undefined}
				className={chip(current === null)}
			>
				All sources
				<span className="tabular-nums text-muted-foreground">{total}</span>
			</Link>
			{sources.map((s) => (
				<Link
					key={s.platform}
					href={href(s.platform)}
					scroll={false}
					aria-current={current === s.platform ? 'true' : undefined}
					className={chip(current === s.platform)}
				>
					<PlatformLogo platform={s.platform} className="size-3.5" />
					{s.name}
					<span className="tabular-nums text-muted-foreground">{s.count}</span>
				</Link>
			))}
		</nav>
	)
}

const ago = (now: number, at: number) =>
	now - at < 60 ? 'just now' : `${formatAge((now - at) * 1000)} ago`

/** A card for an agent outside Buzz, like an agent card, from its events. */
export function OutsideAgentCard({ agent: a, now }: { agent: OutsideAgent; now: number }) {
	return (
		<Link
			href={outsideAgentHref(a.platform, a.agentId)}
			className="group min-w-0 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
		>
			<Card
				className={`h-full gap-0 p-5 transition duration-150 group-hover:-translate-y-0.5 group-hover:border-foreground/20 motion-reduce:transform-none ${a.health === 'failing' ? 'ring-1 ring-destructive/40' : a.health === 'silent' ? 'ring-1 ring-warning/40' : ''} ${a.health === 'quiet' ? 'opacity-80' : ''}`}
			>
				<div className="flex items-center gap-3">
					<div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
						<PlatformLogo platform={a.platform} className="size-5" />
					</div>
					<div className="min-w-0 flex-1">
						<p className="truncate font-semibold">{a.name}</p>
						<p className="flex items-center gap-1.5 text-sm text-muted-foreground">
							<SourceBadge platform={a.platform} />
						</p>
					</div>
					<HealthBadge health={a.health} />
				</div>
				<div className="mt-3 rounded-md bg-muted/60 px-3 py-2">
					<p className="text-xs text-muted-foreground">Last event · {a.lastKind}</p>
					<p className="truncate text-sm font-medium" title={a.lastTitle}>
						{a.lastTitle || 'No title'}
					</p>
				</div>
				<p className="mt-4 text-sm text-muted-foreground">
					Last seen <span className="text-foreground tabular-nums">{ago(now, a.last)}</span>
					{' · '}
					<span className="text-foreground tabular-nums">{a.events.toLocaleString('en-US')}</span>{' '}
					events this week
				</p>
			</Card>
		</Link>
	)
}

/** The grid of outside agents; nothing when there are none. */
export function OutsideAgentGrid({ agents, now }: { agents: OutsideAgent[]; now: number }) {
	if (agents.length === 0) return null
	return (
		<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
			{agents.map((a) => (
				<OutsideAgentCard key={`${a.platform}:${a.agentId}`} agent={a} now={now} />
			))}
		</div>
	)
}

/**
 * Cost by source: each source's estimated spend. Cost reports come from
 * Buzz's signer and OTel today, so a source that reports none shows a dashed
 * "not connected" box rather than $0.
 */
export function CostBySource({
	rows,
	range,
}: {
	rows: { platform: string; name: string; usd: number | null }[]
	range: string
}) {
	return (
		<Card className="gap-4 p-5">
			<div>
				<h2 className="font-semibold">Cost by source</h2>
				<p className="text-xs text-muted-foreground">Estimated, last {range}</p>
			</div>
			<ul className="space-y-2">
				{rows.map((r) => (
					<li
						key={r.platform}
						className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm ${r.usd === null ? 'border border-dashed text-muted-foreground' : 'bg-muted/60'}`}
					>
						<PlatformLogo platform={r.platform} className="size-4" />
						<span className="min-w-0 flex-1 truncate">{r.name}</span>
						{r.usd === null ? (
							<span className="text-xs">not connected</span>
						) : (
							<span className="font-medium tabular-nums">{formatUsd(r.usd)}</span>
						)}
					</li>
				))}
			</ul>
		</Card>
	)
}

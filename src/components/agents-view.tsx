'use client'

import {
	Activity,
	CircleCheck,
	CircleDashed,
	CircleHelp,
	ClockAlert,
	Download,
	EyeOff,
	GitFork,
	type LucideIcon,
	MessageSquare,
	Moon,
	Plus,
	PowerOff,
	RefreshCcwDot,
	Server,
} from 'lucide-react'
import Link from 'next/link'
import { type ReactNode, useState, ViewTransition } from 'react'
import { DriftChip, DriftStrip, HostChip, hasDrift, primaryHost } from '@/components/agent-hosts'
import { ImportDialog, ImportMenu } from '@/components/import-agents-dialog'
import { AnimatedNumber } from '@/components/motion-primitives/animated-number'
import { SourceBadge } from '@/components/source-badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { formatAge } from '@/lib/age'
import type { AgentHosts, HostSummary } from '@/lib/agent-drift'
import { type RosterEntry, rosterCounts } from '@/lib/agent-roster-pure'
import {
	type AgentStatus,
	agentSlug,
	agentStats,
	agentStatus,
	type Elsewhere,
	morphName,
	type Runtimes,
	SORTS,
	type Sort,
	sortAgents,
} from '@/lib/agents'
import type { Agent } from '@/lib/hive'
import { useSettings } from '@/lib/settings'
import type { Runtime } from '@/lib/status-feed'

const STATUS: Record<AgentStatus, { label: string; icon: LucideIcon; tone: string }> = {
	stopped: {
		label: 'Stopped',
		icon: PowerOff,
		tone: 'border-transparent bg-muted text-muted-foreground',
	},
	active: {
		label: 'Active',
		icon: CircleCheck,
		tone: 'border-success/25 bg-success/10 text-success',
	},
	elsewhere: {
		label: 'Active elsewhere',
		icon: EyeOff,
		tone: 'border-info/25 bg-info/10 text-info',
	},
	idle: {
		label: 'Idle',
		icon: Moon,
		tone: 'border-transparent bg-muted text-muted-foreground',
	},
	quiet: {
		label: 'Quiet',
		icon: ClockAlert,
		tone: 'border-warning/25 bg-warning/10 text-warning',
	},
}

const FILTERS = ['all', 'active', 'quiet', 'drift', 'stopped'] as const
// The registry adds two (#224): records that differ from Buzz, and records Buzz hasn't got yet.
type Filter = (typeof FILTERS)[number] | 'sync' | 'unlinked'

const FILTER_LABEL: Partial<Record<Filter, string>> = {
	sync: 'Out of sync',
	unlinked: 'Not on Buzz',
}
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The status feed's age; null when it isn't reported. */
export type FeedInfo = { publishedAt: number; stale: boolean } | null

const ago = (s: number) => (s < 60 ? 'just now' : `${formatAge(s * 1000)} ago`)

// `now` is unix seconds from the server render, so server and client agree.
export function AgentsView({
	agents,
	now,
	runtimes,
	hosts = {},
	hostSummary = [],
	feed,
	elsewhere = {},
	alsoIn = {},
	showSource = false,
	roster = null,
	scoped = false,
}: {
	agents: Agent[]
	now: number
	runtimes: Runtimes
	/** Per agent name, the hosts that report it and how they differ (#86). */
	hosts?: Record<string, AgentHosts>
	/** Each publishing host and how many agents it reports. */
	hostSummary?: HostSummary[]
	feed: FeedInfo
	/** Unreadable channels by agent name (#168), newest first. */
	elsewhere?: Elsewhere
	/** With a project picked (#167): the other projects an agent is in. */
	alsoIn?: Record<string, string[]>
	/** #210: name the source on every card once agents come from more than Buzz. */
	showSource?: boolean
	/** The owner's agent registry (#224); null when there is none to show. */
	roster?: RosterEntry[] | null
	/** A project is picked: registry-only records belong to no project, so they hide. */
	scoped?: boolean
}) {
	const settings = useSettings()
	const [bannerGone, setBannerGone] = useState(false)
	// The Import from… dialog (#226), opened from the header menu or the empty-registry banner.
	const [importOpen, setImportOpen] = useState(false)
	// A pick on this page wins over the saved default until the page reloads.
	const [filterPick, setFilter] = useState<Filter | null>(null)
	const [sortPick, setSort] = useState<Sort | null>(null)
	const filter = filterPick ?? settings.agentFilter
	const sort = sortPick ?? settings.agentSort
	const quietAfterS = settings.quietAfterMinutes * 60
	const stats = agentStats(agents, now, runtimes, quietAfterS, elsewhere)
	const drifting = agents.filter((a) => hasDrift(hosts[a.name])).map((a) => a.name)
	// The host chip shows once two or more hosts publish.
	const manyHosts = hostSummary.length > 1
	// Hidden agents leave this view but still count in the stats and Needs you.
	// Pinned ones go first, keeping the sort order within each group.
	const sorted = sortAgents(agents, sort, now, runtimes, quietAfterS, elsewhere).filter(
		(a) => !settings.hidden.includes(a.name)
	)
	const shown = [
		...sorted.filter((a) => settings.pinned.includes(a.name)),
		...sorted.filter((a) => !settings.pinned.includes(a.name)),
	].filter((a) => {
		const status = agentStatus(a, now, runtimes[a.name], quietAfterS, elsewhere[a.name])
		// Active elsewhere is a kind of active: the agent is working, unseen.
		if (filter === 'unlinked') return false
		if (filter === 'sync') return (entryOf(a)?.drift?.length ?? 0) > 0
		return (
			filter === 'all' ||
			(filter === 'drift' && hasDrift(hosts[a.name])) ||
			status === filter ||
			(filter === 'active' && status === 'elsewhere')
		)
	})
	const entryOf = (a: Agent) =>
		roster?.find((e) => e.pubkey !== null && a.pubkeys.includes(e.pubkey))
	const counts = roster ? rosterCounts(roster) : null
	const unlinked = scoped ? [] : (roster ?? []).filter((e) => e.pubkey === null)
	const showUnlinked = filter === 'all' || filter === 'unlinked'
	const filters: Filter[] = [
		...FILTERS,
		...(counts && counts.outOfSync > 0 ? (['sync'] as const) : []),
		...(counts && counts.notOnBuzz > 0 ? (['unlinked'] as const) : []),
	]
	const sortItems = Object.entries(SORTS).map(([value, label]) => ({
		value,
		label: `Sort: ${label}`,
	}))

	return (
		<>
			<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
				<Stat
					label="Running"
					icon={Activity}
					value={
						feed ? (
							<>
								<AnimatedNumber value={stats.running} />
								<span className="text-lg text-muted-foreground"> / {agents.length}</span>
							</>
						) : (
							<span className="text-muted-foreground">–</span>
						)
					}
					sub={
						!feed
							? 'Runtime not reported'
							: stats.stopped.length
								? `Stopped: ${stats.stopped.join(' · ')}`
								: 'No agent is stopped'
					}
				/>
				<Stat
					label="Hosts"
					icon={Server}
					value={
						hostSummary.length ? (
							hostSummary.length
						) : (
							<span className="text-muted-foreground">–</span>
						)
					}
					sub={
						hostSummary.length
							? hostSummary
									.map((h) => (h.offline ? `${h.host} offline` : `${h.host} ${h.agents}`))
									.join(' · ')
							: 'Host not reported'
					}
					mono
				/>
				<Stat
					label="Config drift"
					icon={GitFork}
					warn={drifting.length > 0}
					value={hostSummary.length ? drifting.length : '–'}
					sub={
						!hostSummary.length
							? 'Host not reported'
							: drifting.length === 0
								? 'Hosts agree'
								: drifting.slice(0, 3).join(' · ') +
									(drifting.length > 3 ? ` +${drifting.length - 3}` : '')
					}
				/>
				<Stat
					label="Messages today"
					icon={MessageSquare}
					value={stats.today}
					sub={
						stats.vsAverage === null
							? 'No history this week'
							: `${stats.vsAverage >= 0 ? '+' : ''}${stats.vsAverage}% vs 7-day average`
					}
				/>
			</div>

			<div className="flex flex-wrap items-center gap-2">
				<h2 className="mr-auto text-lg font-semibold">Agents</h2>
				{roster && <ImportMenu onPick={() => setImportOpen(true)} />}
				{roster && (
					<Button className="h-11 sm:h-9" render={<Link href="/agents/new" />}>
						<Plus aria-hidden />
						New agent
					</Button>
				)}
				{/* Phones: Agents · Sort on row 1, the filter full-width on row 2. */}
				<fieldset className="order-last box-content inline-flex h-11 w-full basis-full rounded-md border shadow-xs sm:order-none sm:box-border sm:h-9 sm:w-auto sm:basis-auto">
					<legend className="sr-only">Filter agents</legend>
					{filters.map((f, i) => (
						<button
							key={f}
							type="button"
							aria-pressed={filter === f}
							onClick={() => setFilter(f)}
							className={`flex min-w-9 flex-1 items-center justify-center px-2 text-sm sm:flex-none sm:px-3 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${i ? 'border-l' : ''} ${filter === f ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-muted'}`}
						>
							{FILTER_LABEL[f] ?? capitalize(f)}
							{counts && f === 'sync' && ` ${counts.outOfSync}`}
							{counts && f === 'unlinked' && ` ${counts.notOnBuzz}`}
						</button>
					))}
				</fieldset>
				<Select items={sortItems} value={sort} onValueChange={(v) => v && setSort(v as Sort)}>
					<SelectTrigger className="h-11! min-w-44 sm:h-9!" aria-label="Sort agents">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{sortItems.map((i) => (
							<SelectItem key={i.value} value={i.value} className="min-h-11 sm:min-h-0">
								{i.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{roster && roster.length === 0 && agents.length > 0 && !scoped && !bannerGone && (
				<Card className="flex-row flex-wrap items-center gap-3.5 border-info/25 bg-info/5 px-4 py-3.5">
					<span className="grid size-[30px] place-items-center rounded-lg bg-info/15 text-info">
						<Download className="size-3.5" aria-hidden />
					</span>
					<div className="min-w-60 flex-1">
						<p className="font-semibold">Start by importing your {agents.length} Buzz agents</p>
						<p className="text-muted-foreground">
							Copies each one&apos;s name, About and picture from its relay profile, so the
							dashboard holds the record from now on. Nothing on the relay changes. Import from…
							stays in the header, so you can run it again any time.
						</p>
					</div>
					<Button variant="outline" className="h-11 sm:h-9" onClick={() => setBannerGone(true)}>
						Not now
					</Button>
					<Button className="h-11 sm:h-9" onClick={() => setImportOpen(true)}>
						<Download aria-hidden />
						Review and import
					</Button>
				</Card>
			)}

			{shown.length === 0 && !(showUnlinked && unlinked.length > 0) ? (
				<p className="text-sm text-muted-foreground">
					{filter === 'all'
						? 'No agents yet.'
						: `No ${FILTER_LABEL[filter]?.toLowerCase() ?? filter} agents right now.`}
				</p>
			) : (
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
					{shown.map((a) => (
						<AgentCard
							key={a.name}
							agent={a}
							now={now}
							runtime={runtimes[a.name]}
							feed={feed}
							hosts={hosts[a.name]}
							manyHosts={manyHosts}
							quietAfterS={quietAfterS}
							unreadable={elsewhere[a.name] ?? []}
							alsoIn={alsoIn[a.name]}
							showSource={showSource}
							synced={entryOf(a)}
						/>
					))}
					{showUnlinked && unlinked.map((e) => <RecordCard key={e.slug} entry={e} />)}
				</div>
			)}
			{roster && <ImportDialog open={importOpen} onOpenChange={setImportOpen} />}
		</>
	)
}

export function Stat({
	label,
	icon: Icon,
	value,
	sub,
	warn = false,
	mono = false,
}: {
	label: string
	icon: LucideIcon
	value: ReactNode
	sub: string
	warn?: boolean
	/** Hostnames in the sub line. */
	mono?: boolean
}) {
	return (
		<Card className="gap-0 p-5">
			<div className="flex items-center justify-between text-sm text-muted-foreground">
				<span>{label}</span>
				<Icon className={`size-4 ${warn ? 'text-warning' : ''}`} aria-hidden />
			</div>
			<div
				className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums ${warn ? 'text-warning' : ''}`}
			>
				{value}
			</div>
			<p className={`mt-1 truncate text-xs text-muted-foreground ${mono ? 'font-mono' : ''}`}>
				{sub}
			</p>
		</Card>
	)
}

function AgentCard({
	agent: a,
	now,
	runtime,
	feed,
	hosts,
	manyHosts,
	quietAfterS,
	unreadable,
	alsoIn,
	showSource,
	synced,
}: {
	agent: Agent
	now: number
	runtime?: Runtime
	feed: FeedInfo
	hosts?: AgentHosts
	manyHosts: boolean
	quietAfterS: number
	unreadable: string[]
	alsoIn?: string[]
	showSource: boolean
	/** Its registry record, when it has one. */
	synced?: RosterEntry | undefined
}) {
	const status = agentStatus(a, now, runtime, quietAfterS, unreadable)
	const ago = a.lastSeenAt ? formatAge((now - a.lastSeenAt) * 1000) : null
	const quiet = status === 'quiet'
	const drift = hasDrift(hosts)
	const multi = hosts?.kinds.includes('multi-host') ?? false
	const host = manyHosts ? primaryHost(hosts) : null

	return (
		<Link
			href={`/agents/${agentSlug(a.name)}${drift ? '#hosts' : ''}`}
			className="group min-w-0 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
		>
			<Card
				className={`h-full gap-0 p-5 transition duration-150 group-hover:-translate-y-0.5 group-hover:border-foreground/20 motion-reduce:transform-none ${multi ? 'ring-1 ring-destructive/40' : drift ? 'ring-1 ring-warning/40' : quiet ? 'ring-1 ring-warning/40' : ''} ${status === 'stopped' ? 'opacity-80' : ''}`}
			>
				<div className="flex items-center gap-3">
					<Morph name={morphName('avatar', agentSlug(a.name))}>
						<Avatar agent={a} />
					</Morph>
					<div className="min-w-0 flex-1">
						<Morph name={morphName('name', agentSlug(a.name))}>
							<p className="truncate font-semibold">{a.name}</p>
						</Morph>
						{(a.role || host || drift || showSource) && (
							<p className="flex items-center gap-1.5 text-sm text-muted-foreground">
								{showSource && <SourceBadge platform="buzz" />}
								{a.role && <span className="truncate">{a.role}</span>}
								{manyHosts &&
									hosts &&
									(drift ? <DriftChip hosts={hosts} /> : host && <HostChip host={host} />)}
							</p>
						)}
					</div>
					<StatusBadge status={status} quietFor={quiet ? ago : null} />
				</div>
				{synced?.drift && synced.drift.length > 0 && (
					<OutOfSyncBadge count={synced.drift.length} className="mt-3" />
				)}
				<RuntimeRow runtime={runtime} now={now} feed={feed} lastSeenAt={a.lastSeenAt} />
				{hosts && drift && <DriftStrip hosts={hosts} now={now} />}
				{status === 'elsewhere' ? (
					<div className="mt-3 rounded-md bg-muted/60 px-3 py-2">
						<p className="text-sm">Active in a channel this dashboard can&apos;t read.</p>
						<p
							className="truncate text-xs text-muted-foreground"
							title={unreadable.map((c) => `#${c}`).join(', ')}
						>
							Member of {unreadable.map((c) => `#${c}`).join(', ')}
						</p>
					</div>
				) : (
					<div className="mt-3 rounded-md bg-muted/60 px-3 py-2">
						<p className="text-xs text-muted-foreground">Working on</p>
						<p className="truncate text-sm font-medium" title={a.workingOn ?? ''}>
							{a.workingOn ?? 'No messages this week'}
						</p>
					</div>
				)}
				<div className="mt-4 flex items-end justify-between gap-3">
					<div className="min-w-0 text-sm text-muted-foreground">
						<p>
							Last seen{' '}
							<span className="text-foreground tabular-nums">
								{ago ? `${ago} ago` : 'not this week'}
							</span>
						</p>
						<p className="truncate">
							{a.homeChannel && `#${a.homeChannel} · `}
							<span className="text-foreground tabular-nums">{a.messagesToday}</span> msgs today
						</p>
					</div>
					<Sparkline values={a.daily} warn={quiet} />
				</div>
				{alsoIn && alsoIn.length > 0 && (
					<p className="mt-3 truncate text-xs text-muted-foreground">Also in {alsoIn.join(', ')}</p>
				)}
			</Card>
		</Link>
	)
}

export function StatusBadge({
	status,
	quietFor = null,
}: {
	status: AgentStatus
	/** "3h": shown as "Quiet 3h". */
	quietFor?: string | null
}) {
	const { label, icon: Icon, tone } = STATUS[status]
	return (
		<span
			className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone}`}
		>
			<Icon className="size-3" aria-hidden />
			{quietFor ? `${label} ${quietFor}` : label}
		</span>
	)
}

export function RuntimeRow({
	runtime: r,
	now,
	feed,
	lastSeenAt,
}: {
	runtime?: Runtime
	now: number
	feed: FeedInfo
	lastSeenAt: number | null
}) {
	if (!r) {
		return (
			<div className="mt-4 flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs text-muted-foreground">
				<CircleHelp className="size-3.5" aria-hidden />
				Runtime not reported
			</div>
		)
	}
	const running = r.state === 'running'
	// Desktop-log runtimes have no last_turn, so fall back to the relay's last
	// message time. Goose runtimes report it.
	const turn = r.lastTurn ?? lastSeenAt
	return (
		<div className="mt-4 flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs">
			<p className="min-w-0 truncate">
				<span
					className={`mr-1.5 inline-block size-2 ${running ? 'rounded-full bg-success' : 'rounded-[2px] bg-muted-foreground/60'}`}
					aria-hidden
				/>
				<span className={running ? 'font-medium text-success' : 'text-muted-foreground'}>
					{running ? 'Running' : r.state === 'stopped' ? 'Stopped' : 'State not reported'}
				</span>
				{r.state !== 'unknown' && (
					<span className="text-muted-foreground tabular-nums">
						{' · '}
						{running ? `up ${formatAge((now - r.since) * 1000)}` : ago(now - r.since)}
					</span>
				)}
				{feed?.stale && (
					<span className="text-warning tabular-nums">
						{' · as of '}
						{ago(now - feed.publishedAt)}
					</span>
				)}
			</p>
			<p className="shrink-0 text-muted-foreground">
				{r.lastTurn === null ? 'Last seen' : 'Last turn'}{' '}
				<span className="text-foreground tabular-nums">
					{turn === null ? 'none' : ago(now - turn)}
				</span>
			</p>
		</div>
	)
}

// The card → agent page morph (DESIGN.md → Motion). `default="none"` keeps
// these from crossfading on every other transition; `share` keeps the pair.
export function Morph({ name, children }: { name: string; children: ReactNode }) {
	return (
		<ViewTransition name={name} share="morph" default="none">
			{children}
		</ViewTransition>
	)
}

export function Avatar({
	agent: a,
	className = 'size-10 text-xs',
}: {
	agent: Agent
	/** Size and initials text size. */
	className?: string
}) {
	// Relay pictures come through /api/avatar (#112); initials when one fails.
	const [failed, setFailed] = useState(false)
	if (a.picture && !failed) {
		return (
			// biome-ignore lint/performance/noImgElement: a remote profile picture at 40px; next/image would need every host allow-listed.
			<img
				src={a.picture}
				alt=""
				className={`shrink-0 rounded-full bg-muted object-cover ${className}`}
				referrerPolicy="no-referrer"
				loading="lazy"
				onError={() => setFailed(true)}
			/>
		)
	}
	const initials = a.name
		.split(' ')
		.map((w) => w[0])
		.join('')
		.slice(0, 2)
	return (
		<span
			className={`flex shrink-0 items-center justify-center rounded-full bg-muted font-medium ${className}`}
			aria-hidden
		>
			{initials}
		</span>
	)
}

// ponytail: a 7-bar SVG copied from the mockup, not a Recharts BarChart. It has
// no axes, tooltip or legend to justify the dependency. Swap it in when
// Pipeline or Timeline adds Recharts.
function Sparkline({ values, warn }: { values: number[]; warn: boolean }) {
	const max = Math.max(1, ...values)
	const [w, gap, h] = [8, 3, 28]
	return (
		<svg
			width={values.length * (w + gap)}
			height={h}
			role="img"
			aria-label={`Messages per day, last 7 days: ${values.join(', ')}`}
			className="shrink-0"
		>
			{values.map((v, i) => {
				const bar = Math.max(2, (v / max) * h)
				return (
					<rect
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed 7-day series.
						key={i}
						x={i * (w + gap)}
						y={h - bar}
						width={w}
						height={bar}
						rx={2}
						fill={warn ? 'var(--warning)' : 'var(--chart-1)'}
						opacity={i === values.length - 1 ? 1 : 0.45}
					/>
				)
			})}
		</svg>
	)
}

function OutOfSyncBadge({ count, className = '' }: { count: number; className?: string }) {
	return (
		<span
			className={`inline-flex w-fit items-center gap-1 rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-medium text-warning ${className}`}
		>
			<RefreshCcwDot className="size-3" aria-hidden />
			Out of sync · {count}
		</span>
	)
}

// A record Buzz doesn't have yet (#224): it opens its edit form, since there is
// no relay agent page to show.
function RecordCard({ entry: e }: { entry: RosterEntry }) {
	const initials = e.name
		.split(' ')
		.map((w) => w[0])
		.join('')
		.slice(0, 2)
	return (
		<Link
			href={`/agents/${e.slug}/edit`}
			className="group min-w-0 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
		>
			<Card className="h-full gap-2 p-5 transition duration-150 group-hover:-translate-y-0.5 group-hover:border-foreground/20 motion-reduce:transform-none">
				<div className="flex items-center gap-3">
					{e.avatarPath ? (
						// biome-ignore lint/performance/noImgElement: the owner-only avatar route; next/image would proxy it.
						<img
							src={e.avatarPath}
							alt=""
							className="size-10 shrink-0 rounded-[10px] bg-muted object-cover"
						/>
					) : (
						<span
							aria-hidden
							className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-muted text-xs font-medium"
						>
							{initials}
						</span>
					)}
					<div className="min-w-0">
						<p className="truncate font-semibold">{e.name}</p>
						{e.role && <p className="truncate text-sm text-muted-foreground">{e.role}</p>}
					</div>
				</div>
				<span className="inline-flex w-fit items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
					<CircleDashed className="size-3" aria-hidden />
					Not on Buzz yet
				</span>
			</Card>
		</Link>
	)
}

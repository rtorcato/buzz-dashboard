import { ChevronRight, Copy, GitFork, Server } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatAge } from '@/lib/age'
import { type AgentHost, type AgentHosts, differs, joinHosts } from '@/lib/agent-drift'

// Host and config drift (#86): the chip and strip on an agent card, and the
// per-host table on the card's popover and the agent page. Icon and text, never
// colour alone. Amber is prompt or model drift, red is running twice.

const WARN = 'border-warning/30 bg-warning/10 text-warning'
const ERR = 'border-destructive/30 bg-destructive/10 text-destructive'

export const hasDrift = (a?: AgentHosts) => (a?.kinds.length ?? 0) > 0
export const isMulti = (a?: AgentHosts) => a?.kinds.includes('multi-host') ?? false

const ago = (s: number) => (s < 60 ? 'just now' : `${formatAge(s * 1000)} ago`)

/** "Prompt differs", "Model differs", "Prompt and model differ". */
export function driftLabel(kinds: AgentHosts['kinds']) {
	const parts = [kinds.includes('prompt') && 'prompt', kinds.includes('model') && 'model'].filter(
		(p) => p !== false
	)
	if (parts.length === 0) return ''
	const text = parts.join(' and ')
	return `${text.charAt(0).toUpperCase()}${text.slice(1)} ${parts.length > 1 ? 'differ' : 'differs'}`
}

/** The host an agent shows on its card: where it runs, else any online host. */
export function primaryHost(a?: AgentHosts): string | null {
	if (!a) return null
	const online = a.hosts.filter((h) => !h.offline)
	return (online.find((h) => h.state === 'running') ?? online[0] ?? a.hosts[0])?.host ?? null
}

export function HostChip({ host }: { host: string }) {
	return (
		<span
			title="Host"
			className="inline-flex h-5 items-center gap-1 rounded-md bg-muted px-1.5 font-mono text-[11.5px] font-medium whitespace-nowrap text-muted-foreground"
		>
			<Server className="size-3" aria-hidden />
			{host}
		</span>
	)
}

/** Replaces the host chip on a drifting agent. */
export function DriftChip({ hosts }: { hosts: AgentHosts }) {
	const multi = isMulti(hosts)
	const n = hosts.hosts.filter((h) => !h.offline).length
	return (
		<span
			className={`inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[11.5px] font-medium whitespace-nowrap ${multi ? ERR : WARN}`}
		>
			{multi ? <Copy className="size-3" aria-hidden /> : <GitFork className="size-3" aria-hidden />}
			{multi ? `${n} hosts` : `${n} hosts · drift`}
		</span>
	)
}

/**
 * Under the runtime row: what differs and where, with the per-host table in a
 * popover on hover or card focus. "Compare" is the card's own link to the
 * agent page's Hosts card, so it isn't a nested anchor.
 */
export function DriftStrip({ hosts: a, now }: { hosts: AgentHosts; now: number }) {
	const multi = isMulti(a)
	const running = a.hosts.filter((h) => h.state === 'running' && !h.offline)
	const other = a.hosts
		.filter((h) => !h.offline)
		.slice(1)
		.map((h) => h.host)
	return (
		<div className="group/drift relative mt-3">
			<div
				className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs ${multi ? ERR : WARN}`}
			>
				{multi ? (
					<Copy className="size-3.5 shrink-0" aria-hidden />
				) : (
					<GitFork className="size-3.5 shrink-0" aria-hidden />
				)}
				<p className="min-w-0 flex-1 truncate text-foreground">
					{multi ? (
						<>
							<b className="font-semibold">Running on {running.length} hosts.</b>{' '}
							<span className="font-mono">{joinHosts(running.map((h) => h.host))}</span>. Replies
							may double.
						</>
					) : (
						<>
							<b className="font-semibold">{driftLabel(a.kinds)}</b> on{' '}
							<span className="font-mono">{joinHosts(other)}</span>
						</>
					)}
				</p>
				<span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border bg-card px-1.5 py-0.5 text-xs font-medium text-foreground">
					Compare
					<ChevronRight className="size-3" aria-hidden />
				</span>
			</div>
			<div className="pointer-events-none absolute top-full left-0 z-20 mt-2 hidden w-[28rem] max-w-[85vw] rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg group-hover/drift:block group-focus-visible:block">
				<HostsTable hosts={a} now={now} />
				<p className="mt-2 text-xs text-muted-foreground">
					Hashes only; the prompt text is never published.
				</p>
			</div>
		</div>
	)
}

const cell = 'px-2 py-1.5 whitespace-nowrap'
const tint = (kind: 'warn' | 'err' | null) =>
	kind === 'err'
		? 'bg-destructive/10 font-medium text-destructive'
		: kind === 'warn'
			? 'bg-warning/10 font-medium text-warning'
			: 'text-muted-foreground'

/** One row per host; cells that differ between online hosts are tinted. */
export function HostsTable({
	hosts: a,
	now,
	full = false,
}: {
	hosts: AgentHosts
	now: number
	/** The agent page also shows the runtime next to the model. */
	full?: boolean
}) {
	const online = a.hosts.filter((h) => !h.offline)
	const promptDiffers = differs(online.map((h) => h.promptHash))
	const modelDiffers = differs(online.map((h) => h.model))
	const multi = isMulti(a)
	return (
		<div className="overflow-x-auto">
			<table className="w-full border-separate border-spacing-0 text-xs">
				<thead>
					<tr className="text-left text-muted-foreground">
						{['Host', 'State', 'Model', 'Prompt', 'Respond to'].map((h) => (
							<th key={h} className="border-b px-2 py-1.5 font-medium">
								{h}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{a.hosts.map((h) => (
						<HostRow
							key={h.host}
							h={h}
							now={now}
							full={full}
							state={multi && !h.offline && h.state === 'running' ? 'err' : null}
							model={!h.offline && modelDiffers ? 'warn' : null}
							prompt={!h.offline && promptDiffers ? 'warn' : null}
						/>
					))}
				</tbody>
			</table>
		</div>
	)
}

function HostRow({
	h,
	now,
	full,
	state,
	model,
	prompt,
}: {
	h: AgentHost
	now: number
	full: boolean
	state: 'warn' | 'err' | null
	model: 'warn' | 'err' | null
	prompt: 'warn' | 'err' | null
}) {
	const running = h.state === 'running'
	let stateText: ReactNode = 'Not reported'
	if (h.offline) stateText = 'Offline'
	else if (running) stateText = `Running · up ${formatAge((now - h.since) * 1000)}`
	else if (h.state === 'stopped') stateText = `Stopped · ${ago(now - h.since)}`
	return (
		<tr className="[&:not(:last-child)>td]:border-b">
			<td className={`${cell} font-mono`}>
				{h.host}
				<span className="ml-1.5 rounded bg-muted px-1.5 text-[10.5px] text-muted-foreground">
					{ago(now - h.publishedAt)}
				</span>
			</td>
			<td className={`${cell} ${tint(state)}`}>
				<span
					className={`mr-1.5 inline-block size-2 ${running && !h.offline ? `rounded-full ${state === 'err' ? 'bg-destructive' : 'bg-success'}` : 'rounded-[2px] bg-muted-foreground/60'}`}
					aria-hidden
				/>
				{stateText}
			</td>
			<td className={`${cell} font-mono ${tint(model)}`}>
				{(full && h.runtime ? `${h.runtime} · ` : '') + (h.model ?? '–')}
			</td>
			<td className={`${cell} font-mono ${tint(prompt)}`}>
				{h.promptHash ? `${h.promptHash.slice(0, 7)}…` : '–'}
			</td>
			<td className={`${cell} text-muted-foreground`}>{h.respondTo ?? '–'}</td>
		</tr>
	)
}

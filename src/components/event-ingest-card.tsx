'use client'

import { cn } from 'cn'
import {
	BookOpen,
	Check,
	CircleCheckBig,
	KeyRound,
	Lock,
	Pencil,
	Plug,
	RotateCcw,
	Trash2,
	TriangleAlert,
	UserPlus,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useState } from 'react'
import { ConnectAgentDialog } from '@/components/connect-agent-dialog'
import { CopyButton } from '@/components/copy-button'
import { HostChip, HostsField } from '@/components/ingest-hosts-field'
import { PlatformLogo, SourceBadge } from '@/components/source-badge'
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { formatAge } from '@/lib/age'
import { call } from '@/lib/ingest-client'
import type { PlatformAgent } from '@/lib/ingest-tokens'
import { platformName } from '@/lib/platforms'

// DESIGN.md → Settings → Sources → Event ingest (#199), to Arcee's mockup
// signed off by the owner on 2026-11-24: one row per platform token, a
// shown-once token, a chip editor for link hosts, and plain confirms for
// rotate and revoke.

export type PlatformRow = {
	platform: string
	masked: string
	linkHosts: string[]
	createdAt: string
	lastEventAt: string | null
}

export const INGEST_DOCS = 'https://docs.torcato.dev/buzz-dashboard/docs/event-ingest'

const shortDate = (iso: string) =>
	new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export function EventIngestCard({
	endpoint,
	platforms,
	defaultHosts,
	canEdit,
	now,
}: {
	endpoint: string
	platforms: PlatformRow[]
	/** github.com and the relay host, for a new platform. */
	defaultHosts: string[]
	canEdit: boolean
	/** The server's clock, so "last event 4m ago" renders the same on both sides. */
	now: number
}) {
	const router = useRouter()
	// The full token, only right after it was created or rotated.
	const [fresh, setFresh] = useState<{
		platform: string
		token: string
	} | null>(null)
	// The Connect an agent dialog; `start` skips the picker for a row's Add agent.
	const [connect, setConnect] = useState<{ start: string | null } | null>(null)
	const [editing, setEditing] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const issue = async (platform: string) => {
		setBusy(true)
		setError(null)
		const r = await call('/api/sources/platforms', 'POST', { platform })
		setBusy(false)
		if (!r.ok) {
			setError(r.error)
			return false
		}
		setFresh({ platform, token: (r.data as { token: string }).token })
		router.refresh()
		return true
	}

	const revoke = async (platform: string) => {
		setBusy(true)
		setError(null)
		const r = await call(`/api/sources/platforms/${platform}`, 'DELETE')
		setBusy(false)
		if (!r.ok) return setError(r.error)
		if (fresh?.platform === platform) setFresh(null)
		router.refresh()
	}

	const saveHosts = async (platform: string, linkHosts: string[]) => {
		setBusy(true)
		setError(null)
		const r = await call(`/api/sources/platforms/${platform}`, 'PATCH', {
			linkHosts,
		})
		setBusy(false)
		if (!r.ok) return setError(r.error)
		setEditing(null)
		router.refresh()
	}

	// A token just created for a platform the list hasn't caught up with yet.
	const rows =
		fresh && !platforms.some((p) => p.platform === fresh.platform)
			? [
					...platforms,
					{
						platform: fresh.platform,
						masked: '',
						linkHosts: [],
						createdAt: new Date(now).toISOString(),
						lastEventAt: null,
					},
				]
			: platforms

	return (
		<div className="space-y-0">
			<div className="space-y-4 pb-5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<h3 className="flex items-center gap-2 font-medium">
						<Plug className="size-4 text-muted-foreground" aria-hidden />
						Event ingest
					</h3>
					<Button
						className="h-9 max-md:h-11"
						disabled={!canEdit || busy}
						onClick={() => setConnect({ start: null })}
					>
						<UserPlus aria-hidden />
						Connect an agent
					</Button>
				</div>
				<div className="space-y-2">
					<p className="text-xs text-muted-foreground">
						Endpoint · one token per platform. The platform comes from the token, never the request
						body.
					</p>
					<div className="flex items-center gap-2">
						<code className="min-w-0 flex-1 truncate rounded-md border bg-muted px-3 py-2 font-mono text-[13px]">
							POST {endpoint}
						</code>
						<CopyButton value={endpoint} label="Copy endpoint" />
					</div>
				</div>
				{error && (
					<p role="alert" className="text-xs text-destructive">
						{error}
					</p>
				)}
			</div>

			{rows.length === 0 ? (
				<div className="flex flex-col items-center gap-2 border-t px-4 py-10 text-center">
					<span className="flex size-9 items-center justify-center rounded-md bg-muted text-muted-foreground">
						<Plug className="size-4" aria-hidden />
					</span>
					<p className="font-medium">No platforms yet</p>
					<p className="max-w-md text-sm text-muted-foreground">
						Add one for each place your agents run, like buzz, claude-code or github-actions. Each
						gets its own token.
					</p>
				</div>
			) : (
				<ul className="-mx-4 divide-y border-t sm:-mx-6">
					{rows.map((p) => (
						<PlatformItem
							key={p.platform}
							row={p}
							now={now}
							fresh={fresh?.platform === p.platform ? fresh.token : null}
							onDone={() => setFresh(null)}
							editing={editing === p.platform}
							onEdit={() => setEditing(p.platform)}
							onCancelEdit={() => setEditing(null)}
							onSaveHosts={(hosts) => saveHosts(p.platform, hosts)}
							onRotate={() => issue(p.platform)}
							onAddAgent={() => setConnect({ start: p.platform })}
							onRevoke={() => revoke(p.platform)}
							canEdit={canEdit}
							busy={busy}
							endpoint={endpoint}
						/>
					))}
				</ul>
			)}

			<p className="-mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 pt-4 text-xs text-muted-foreground sm:-mx-6 sm:px-6">
				<span className="flex items-center gap-2">
					<Lock className="size-3.5 shrink-0" aria-hidden />
					Tokens are hashed. Only the last 4 characters are kept. Rotate or revoke one platform
					without touching the others.
				</span>
				<a
					href={INGEST_DOCS}
					target="_blank"
					rel="noreferrer"
					className="inline-flex items-center gap-1.5 text-foreground underline underline-offset-3"
				>
					<BookOpen className="size-3.5" aria-hidden />
					Ingest API docs
				</a>
			</p>

			<ConnectAgentDialog
				open={connect !== null}
				onOpenChange={(o) => !o && setConnect(null)}
				endpoint={endpoint}
				defaultHosts={defaultHosts}
				tokens={platforms.map((p) => ({ platform: p.platform, agents: 0 }))}
				startPlatform={connect?.start ?? null}
			/>
		</div>
	)
}

function StatusBadge({ last }: { last: string | null }) {
	return last ? (
		<span className="inline-flex items-center gap-1 rounded-md border border-success/20 bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success">
			<CircleCheckBig className="size-3" aria-hidden />
			Receiving
		</span>
	) : (
		<span className="inline-flex items-center gap-1 rounded-md border border-warning/20 bg-warning/10 px-1.5 py-0.5 text-xs font-medium text-warning">
			<TriangleAlert className="size-3" aria-hidden />
			No events yet
		</span>
	)
}

function PlatformItem({
	row,
	now,
	fresh,
	onDone,
	editing,
	onEdit,
	onCancelEdit,
	onSaveHosts,
	onRotate,
	onAddAgent,
	onRevoke,
	canEdit,
	busy,
	endpoint,
}: {
	row: PlatformRow
	now: number
	fresh: string | null
	onDone: () => void
	editing: boolean
	onEdit: () => void
	onCancelEdit: () => void
	onSaveHosts: (hosts: string[]) => void
	onRotate: () => void
	onAddAgent: () => void
	onRevoke: () => void
	canEdit: boolean
	busy: boolean
	endpoint: string
}) {
	const off = !canEdit || busy
	const [agents, setAgents] = useState<PlatformAgent[] | null>(null)
	const loadAgents = async () => {
		setAgents(null)
		const r = await call(`/api/sources/platforms/${row.platform}/agents`, 'GET')
		setAgents(r.ok ? (r.data as { agents: PlatformAgent[] }).agents : [])
	}
	// On a phone the actions wrap under the link hosts (mockup state 9).
	const actions = (className: string) => (
		<div className={cn('flex items-center gap-1', className)}>
			<Button variant="ghost" className="h-9 max-md:h-11" disabled={off} onClick={onAddAgent}>
				<UserPlus aria-hidden />
				Add agent
			</Button>
			<ConfirmAction
				trigger={
					<>
						<RotateCcw aria-hidden />
						Rotate
					</>
				}
				variant="outline"
				disabled={off}
				title={`Rotate the ${row.platform} token?`}
				onOpenChange={(o) => o && void loadAgents()}
				description={
					<>
						The old token stops working right away. Every{' '}
						<code className="font-mono">{row.platform}</code> agent stops reporting until it has the
						new one. Link hosts stay as they are. The new token is shown once.
					</>
				}
				extra={<RotateAgents platform={row.platform} agents={agents} now={now} />}
				action="Rotate"
				onConfirm={onRotate}
			/>
			<ConfirmAction
				trigger={
					<>
						<Trash2 aria-hidden />
						Revoke
					</>
				}
				variant="ghost"
				triggerClassName="text-destructive hover:text-destructive"
				disabled={off}
				title={`Revoke the ${row.platform} token?`}
				description={
					<>
						Anything posting as <code className="font-mono">{row.platform}</code> gets 401 from now
						on. Its past events stay on the timeline. The other platforms keep working. This can’t
						be undone.
					</>
				}
				action={
					<>
						<Trash2 aria-hidden />
						Revoke
					</>
				}
				onConfirm={onRevoke}
			/>
		</div>
	)
	const meta = [
		// The mockup's short mask: hive_evt_••••a3f9.
		row.masked ? `hive_evt_••••${row.masked.slice(-4)}` : null,
		`created ${shortDate(row.createdAt)}`,
		row.lastEventAt && `last event ${formatAge(now - new Date(row.lastEventAt).getTime())} ago`,
	].filter(Boolean)

	return (
		<li
			className={cn(
				'flex gap-3 px-4 py-4 sm:px-6',
				fresh && 'border-l-2 border-l-primary bg-primary/5'
			)}
		>
			<span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
				<PlatformLogo platform={row.platform} className="size-[18px]" />
			</span>
			<div className="min-w-0 flex-1 space-y-2">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="min-w-0 space-y-1">
						<p className="flex flex-wrap items-center gap-2">
							<span className="font-mono font-medium">{row.platform}</span>
							{platformName(row.platform) !== row.platform && (
								<SourceBadge platform={row.platform} />
							)}
							{fresh ? (
								<span className="inline-flex items-center gap-1 rounded-md border border-warning/20 bg-warning/10 px-1.5 py-0.5 text-xs font-medium text-warning">
									<KeyRound className="size-3" aria-hidden />
									New token
								</span>
							) : (
								<StatusBadge last={row.lastEventAt} />
							)}
						</p>
						{!fresh && (
							<p className="font-mono text-xs text-muted-foreground">{meta.join(' · ')}</p>
						)}
					</div>
					{fresh ? (
						<Button variant="outline" className="h-9 max-md:h-11" onClick={onDone}>
							<Check aria-hidden />
							Done
						</Button>
					) : (
						actions('max-sm:hidden')
					)}
				</div>

				{fresh && (
					<div className="space-y-2">
						<div className="flex items-center gap-2">
							<code className="min-w-0 flex-1 truncate rounded-md border bg-muted px-3 py-2 font-mono text-[13px]">
								{fresh}
							</code>
							<CopyButton value={fresh} label="Copy token" />
						</div>
						<p className="text-xs text-warning">
							Copy it now. It isn’t shown again. Send it as{' '}
							<code className="font-mono">Authorization: Bearer …</code> to{' '}
							<code className="font-mono">{endpoint}</code>.
						</p>
					</div>
				)}

				{editing ? (
					<HostsEditor
						initial={row.linkHosts}
						busy={busy}
						onSave={onSaveHosts}
						onCancel={onCancelEdit}
					/>
				) : (
					row.linkHosts.length + Number(!fresh) > 0 && (
						<p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
							<span className="mr-1">Link hosts</span>
							{row.linkHosts.map((h) => (
								<HostChip key={h} host={h} />
							))}
							{!fresh && (
								<Button
									variant="ghost"
									size="sm"
									className="max-md:h-11"
									disabled={off}
									onClick={onEdit}
								>
									<Pencil aria-hidden />
									Edit
								</Button>
							)}
						</p>
					)
				)}
				{!fresh && !editing && actions('pt-1 sm:hidden')}
			</div>
		</li>
	)
}

function ConfirmAction({
	trigger,
	variant,
	triggerClassName,
	disabled,
	title,
	description,
	action,
	onConfirm,
	onOpenChange,
	extra,
}: {
	trigger: ReactNode
	variant: 'outline' | 'ghost'
	triggerClassName?: string
	disabled: boolean
	title: string
	description: ReactNode
	action: ReactNode
	onConfirm: () => void
	onOpenChange?: (open: boolean) => void
	/** Below the description: what the action will cut off. */
	extra?: ReactNode
}) {
	return (
		<AlertDialog onOpenChange={onOpenChange}>
			<AlertDialogTrigger
				render={
					<Button
						variant={variant}
						className={cn('h-9 max-md:h-11', triggerClassName)}
						disabled={disabled}
					/>
				}
			>
				{trigger}
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				{extra}
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction variant="destructive" onClick={onConfirm}>
						{action}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	)
}

function HostsEditor({
	initial,
	busy,
	onSave,
	onCancel,
}: {
	initial: string[]
	busy: boolean
	onSave: (hosts: string[]) => void
	onCancel: () => void
}) {
	const [hosts, setHosts] = useState(initial)
	return (
		<div className="space-y-3 pt-1">
			<HostsField
				hosts={hosts}
				onChange={setHosts}
				label="Allowed link hosts"
				hint="Exact hostnames, https only. Press Enter to add. A link to any other host is rejected with 400."
			/>
			<div className="flex items-center gap-2">
				<Button className="h-9 max-md:h-11" disabled={busy} onClick={() => onSave(hosts)}>
					Save hosts
				</Button>
				<Button variant="ghost" className="h-9 max-md:h-11" onClick={onCancel}>
					Cancel
				</Button>
			</div>
		</div>
	)
}

/** The agents a rotate will cut off, with how long since each last posted. */
function RotateAgents({
	platform,
	agents,
	now,
}: {
	platform: string
	agents: PlatformAgent[] | null
	now: number
}) {
	const [clock, setClock] = useState(now)
	useEffect(() => setClock(Date.now()), [])
	if (agents === null) {
		return <p className="text-xs text-muted-foreground">Checking who reports as {platform}…</p>
	}
	if (agents.length === 0) {
		return (
			<p className="text-xs text-muted-foreground">
				No agent has posted with this token yet, so nothing is cut off.
			</p>
		)
	}
	return (
		<div className="space-y-2">
			<ul className="space-y-1.5 text-sm">
				{agents.map((a) => (
					<li key={a.agentId} className="flex items-center gap-2.5">
						<span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium uppercase">
							{a.agent.slice(0, 2)}
						</span>
						<b className="min-w-0 truncate font-medium">{a.agent}</b>
						<SourceBadge platform={platform} />
						<span className="ml-auto shrink-0 text-xs text-muted-foreground">
							{formatAge(Math.max(0, clock - new Date(a.lastEventAt).getTime()))} ago
						</span>
					</li>
				))}
			</ul>
			<p className="text-xs text-muted-foreground">
				Update <code className="font-mono">HIVE_EVT_TOKEN</code> wherever they run, right after, so
				no events are missed.
			</p>
		</div>
	)
}

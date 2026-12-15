'use client'

import { cn } from 'cn'
import {
	CircleAlert,
	Ellipsis,
	FlaskConical,
	KeyRound,
	LoaderCircle,
	Lock,
	Pause,
	Play,
	PlugZap,
	Send,
	Terminal,
	TriangleAlert,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from '@/components/ui/sheet'
import { formatAge } from '@/lib/age'
import { replyFilter } from '@/lib/ask-sign'
import { commandProblem, commandTemplate, type JobAction, REASON_MAX } from '@/lib/jobs-command'
import {
	ACTION_WORD,
	actionStates,
	canResume,
	effectiveJob,
	FAILED_PILL,
	hostName,
	inFlight,
	LISTENER_WINDOW_S,
	LOCK_NOTE,
	LOCK_PILL,
	type Lock as LockKind,
	lockReason,
	type Pending,
	type PendingMap,
	parseReply,
	type RowCommand,
	readStored,
	rowCommand,
	STORE_KEY,
} from '@/lib/jobs-ui'
import { nostrExtension, relayWrite, SignError } from '@/lib/nostr-browser'
import { useOwnerPoster } from './ask-poster'

// Jobs commands (#108, phase 2), DESIGN.md → Jobs. The owner's NIP-07
// extension signs one Buzz message per command, the dashboard's
// /api/jobs/command checks it and passes it on, and the Mac's listener acts
// and replies in the same channel. Nothing here talks to launchd, and the
// dashboard holds no key that can send a command. Schedule and env changes are
// not commands (there is no Edit here until #269 builds its route).

/** What the page hands the controls. Public keys and URLs only. */
export type JobsControl = {
	/** The signed-in hive owner. Anyone else gets the viewer's version. */
	owner: boolean
	/** JOBS_CONTROL_CHANNEL, or null while the listener isn't set up. */
	channel: string | null
	/** The relay's `https://…/events`, which the relay auth must name. */
	relayEventsUrl: string | null
	/** The relay's websocket address, for watching for the Mac's reply. */
	relayWs: string | null
	/** The signed-in Nostr key; null under a proxy sign-in. */
	ownerPubkey: string | null
	buzzUrl: string | null
	/** The feed's host, e.g. "M4 · mac-studio". */
	host: string
	/** Unix seconds the Mac published jobs.json. */
	feedAt: number
	/** No new jobs.json for over 10 minutes. */
	stale: boolean
	/** The hive is paused for usage, so a job with no `paused_by` may be that. */
	hivePausedForUsage: boolean
	/** Server clock, so the first render matches the server's. */
	serverNow: number
}

/** The slice of a job the dialogs and slots show. Plain data, so a server row can pass it. */
export type RowJob = {
	label: string
	name: string
	purpose: string
	schedule: string
	next: string | null
	paused: boolean
	pausedBy: 'owner' | 'usage' | null
	pausedAt: number | null
	pausedReason: string | null
	/** Unix seconds and exit code of the last run, or null. */
	lastRun: { at: number; exit: number } | null
	wakes: { name: string; stale: boolean }[]
}

type DialogState =
	| { kind: 'run' | 'pause'; job: RowJob }
	/** `id` is the command once sent; null while it still has to be signed. */
	| { kind: 'dry-run'; job: RowJob; id: string | null }

type SendResult = { ok: true; id: string } | { ok: false; why: string }

type Api = {
	control: JobsControl
	lock: LockKind | null
	pending: PendingMap
	now: number
	host: string
	send: (job: RowJob, action: JobAction, reason?: string) => Promise<SendResult>
	open: (d: DialogState) => void
	dismiss: (label: string) => void
	markSeen: (label: string) => void
	/** The row's command and its job as the row shows it. */
	view: (job: RowJob) => { cmd: RowCommand | null; paused: boolean }
	retry: (job: RowJob, action: JobAction) => void
}

const Ctx = createContext<Api | null>(null)

function useJobs(): Api {
	const api = useContext(Ctx)
	if (!api) throw new Error('Jobs controls used outside <JobsControls>')
	return api
}

const nowS = () => Math.floor(Date.now() / 1000)
/** How long after a command to keep listening for its reply. */
const LISTEN_S = 3600
/** The ticking clock: every second while something counts seconds, else slowly. */
const SLOW_TICK_MS = 15_000

/** The row as a plain `Job`, for the rules in jobs-ui.ts. */
const asJob = (j: RowJob) => ({
	label: j.label,
	name: j.name,
	paused: j.paused,
	pausedBy: j.pausedBy,
	pausedAt: j.pausedAt,
	pausedReason: j.pausedReason,
})

export function JobsControls({ control, children }: { control: JobsControl; children: ReactNode }) {
	const router = useRouter()
	const poster = useOwnerPoster(control.relayWs, control.ownerPubkey)
	const lock = lockReason({
		owner: control.owner,
		channelSet: control.channel !== null && control.relayEventsUrl !== null,
		signer: poster.state,
	})
	const host = hostName(control.host)
	const [pending, setPending] = useState<PendingMap>({})
	const [dialog, setDialog] = useState<DialogState | null>(null)
	const [now, setNow] = useState(control.serverNow)
	const [said, setSaid] = useState('')
	const loaded = useRef(false)
	const followed = useRef(new Map<string, () => void>())
	const prevKinds = useRef(new Map<string, string>())

	// Stored commands come back after a reload. Viewers never have any.
	useEffect(() => {
		const t = nowS()
		setNow(t)
		if (control.owner) setPending(readStored(localStorage.getItem(STORE_KEY), t))
		loaded.current = true
	}, [control.owner])

	useEffect(() => {
		if (!loaded.current || !control.owner) return
		try {
			localStorage.setItem(STORE_KEY, JSON.stringify(pending))
		} catch {
			// Private mode or a full disk: the row just forgets on reload.
		}
	}, [pending, control.owner])

	const entries = Object.entries(pending)
	const counting = entries.some(([, p]) => {
		const c = rowCommand(p, now, control.feedAt)
		return c?.kind === 'waiting' || (c?.kind === 'running' && c.spinning)
	})
	useEffect(() => {
		if (entries.length === 0) return
		const t = setInterval(() => setNow(nowS()), counting ? 1000 : SLOW_TICK_MS)
		return () => clearInterval(t)
	}, [entries.length, counting])

	// A confirmed run, pause or resume clears with the next jobs.json, so ask for the page again.
	const awaitingFeed = entries.some(
		([, p]) => p.reply?.ok && p.action !== 'dry-run' && control.feedAt <= p.reply.at
	)
	useEffect(() => {
		if (!awaitingFeed) return
		const t = setInterval(() => router.refresh(), 30_000)
		return () => clearInterval(t)
	}, [awaitingFeed, router])

	// Forget what the feed has caught up with.
	useEffect(() => {
		if (!loaded.current) return
		setPending((cur) => {
			const keep = Object.entries(cur).filter(([, p]) => rowCommand(p, now, control.feedAt))
			return keep.length === Object.keys(cur).length ? cur : Object.fromEntries(keep)
		})
	}, [now, control.feedAt])

	// Watch for each unanswered command's reply, as long as it might still come.
	const { listen, state: signer } = poster
	useEffect(() => {
		const open = followed.current
		if (signer !== 'ready' || !control.channel) return
		for (const p of Object.values(pending)) {
			if (p.reply || open.has(p.id) || nowS() - p.sentAt > LISTEN_S) continue
			open.set(p.id, () => {})
			void listen(replyFilter(control.channel, p.id, p.sentAt), (e) => {
				const reply = parseReply(e.content, p, e.created_at)
				if (!reply) return
				setPending((cur) => {
					const mine = cur[p.job]
					return mine && mine.id === p.id && !mine.reply
						? { ...cur, [p.job]: { ...mine, reply } }
						: cur
				})
			}).then(
				(off) => open.set(p.id, off),
				() => open.delete(p.id)
			)
		}
	}, [pending, signer, control.channel, listen])
	useEffect(() => {
		const open = followed.current
		return () => {
			for (const off of open.values()) off()
			open.clear()
		}
	}, [])

	// One polite sentence per change of state. The ticking seconds are never announced.
	useEffect(() => {
		const prev = prevKinds.current
		for (const [label, p] of Object.entries(pending)) {
			const c = rowCommand(p, now, control.feedAt)
			const kind = c ? `${c.kind}:${p.id}` : ''
			if (prev.get(label) === kind) continue
			prev.set(label, kind)
			const name = label.replace(/^xyz\.buzz\.fizz\./, '')
			if (c?.kind === 'failed') setSaid(`${name}: ${FAILED_PILL[p.action].toLowerCase()}`)
			else if (c?.kind === 'no-reply') setSaid(`${name}: no reply`)
			else if (c?.kind === 'waiting') setSaid(`${name}: ${ACTION_WORD[p.action]} sent`)
			else if (c) setSaid(`${name}: ${ACTION_WORD[p.action]} confirmed`)
		}
	}, [pending, now, control.feedAt])

	const send = useCallback(
		async (job: RowJob, action: JobAction, reason?: string): Promise<SendResult> => {
			if (lock && lock !== 'checking') return { ok: false, why: LOCK_NOTE[lock] }
			const n = nostrExtension()
			if (!n || !control.channel || !control.relayEventsUrl) {
				return { ok: false, why: LOCK_NOTE['no-signer'] }
			}
			const text = reason?.trim()
			const command = {
				action,
				job: job.label,
				nonce: crypto.randomUUID(),
				...(text ? { reason: text } : {}),
			}
			const problem = commandProblem(command)
			if (problem) return { ok: false, why: problem }
			const at = nowS()
			try {
				const event = await relayWrite(
					n,
					control.relayEventsUrl,
					commandTemplate(control.channel, command, at),
					'/api/jobs/command'
				)
				const p: Pending = {
					id: event.id,
					action,
					job: job.label,
					sentAt: at,
					...(text ? { reason: text } : {}),
				}
				setNow(at)
				setPending((cur) => ({ ...cur, [job.label]: p }))
				return { ok: true, id: event.id }
			} catch (e) {
				return {
					ok: false,
					why:
						e instanceof SignError
							? e.message
							: "Couldn't send it. Check your connection and try again.",
				}
			}
		},
		[lock, control.channel, control.relayEventsUrl]
	)

	const dismiss = useCallback(
		(label: string) =>
			setPending((cur) => {
				const { [label]: _gone, ...rest } = cur
				return rest
			}),
		[]
	)
	const markSeen = useCallback(
		(label: string) =>
			setPending((cur) => (cur[label] ? { ...cur, [label]: { ...cur[label], seen: true } } : cur)),
		[]
	)

	const view = useCallback(
		(job: RowJob) => {
			const cmd = rowCommand(pending[job.label], now, control.feedAt)
			return { cmd, paused: effectiveJob(asJob(job), cmd).paused }
		},
		[pending, now, control.feedAt]
	)

	const open = useCallback((d: DialogState) => setDialog(d), [])
	const retry = useCallback(
		(job: RowJob, action: JobAction) => {
			if (action === 'resume') {
				void send(job, 'resume').then((r) => !r.ok && toast.error(r.why))
				return
			}
			setDialog(action === 'dry-run' ? { kind: 'dry-run', job, id: null } : { kind: action, job })
		},
		[send]
	)

	const api = useMemo<Api>(
		() => ({ control, lock, pending, now, host, send, open, dismiss, markSeen, view, retry }),
		[control, lock, pending, now, host, send, open, dismiss, markSeen, view, retry]
	)

	return (
		<Ctx.Provider value={api}>
			{children}
			<p className="sr-only" role="status" aria-live="polite">
				{said}
			</p>
			<ConfirmDialog dialog={dialog} onClose={() => setDialog(null)} />
			<DryRunDialog
				dialog={dialog?.kind === 'dry-run' ? dialog : null}
				onClose={() => setDialog(null)}
				onStarted={(id) => setDialog((d) => (d?.kind === 'dry-run' ? { ...d, id } : d))}
			/>
		</Ctx.Provider>
	)
}

// ------------------------------------------------------------------ the header

/** Why the actions are off, as a pill by the title. Nothing when they work. */
export function JobsHeaderPill() {
	const { lock } = useJobs()
	if (!lock || lock === 'checking') return null
	const Icon = lock === 'viewer' ? Lock : lock === 'no-listener' ? PlugZap : KeyRound
	return (
		<span className="inline-flex items-center gap-2 rounded-full border border-dashed px-3 py-1 text-xs text-muted-foreground max-md:hidden">
			<Icon className="size-3.5" aria-hidden />
			{LOCK_PILL[lock]}
		</span>
	)
}

// ----------------------------------------------------------------- the row

/** The row's `<li>`, with a violet left edge while its command waits on the Mac. */
export function JobRowFrame({
	job,
	className,
	children,
}: {
	job: RowJob
	className: string
	children: ReactNode
}) {
	const { view } = useJobs()
	const waiting = inFlight(view(job).cmd)
	return (
		<li className={className} style={waiting ? { borderLeftColor: 'var(--series-1)' } : undefined}>
			{children}
		</li>
	)
}

const PILL = 'inline-flex h-6 w-fit items-center gap-1 rounded-full border px-2 text-xs font-medium'
// Violet text on a 12% violet fill: 8.2:1. `text-primary` is 3.4:1 and fails AA.
const VIOLET = 'border-series-1/30 bg-series-1/12 text-[#b4abff]'
const LINK =
	'text-[#b4abff] underline-offset-2 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center'

const spin = 'animate-spin motion-reduce:animate-none'

/** The status pill: "Pausing…" or "Resuming…" in flight, else the feed's (or the confirmed) one. */
export function JobStatusSlot({
	job,
	alt,
	children,
}: {
	job: RowJob
	/** The pill for the opposite paused state, from the same row. */
	alt: ReactNode
	children: ReactNode
}) {
	const { view } = useJobs()
	const { cmd, paused } = view(job)
	if (cmd?.kind === 'waiting' && (cmd.p.action === 'pause' || cmd.p.action === 'resume')) {
		return (
			<span className={cn(PILL, VIOLET)}>
				<LoaderCircle className={cn('size-3', spin)} aria-hidden />
				{cmd.p.action === 'pause' ? 'Pausing…' : 'Resuming…'}
			</span>
		)
	}
	return <>{paused !== job.paused ? alt : children}</>
}

const SUB = 'block text-xs text-muted-foreground'

/** The schedule, struck through while the job is paused, with who paused it. */
export function JobScheduleSlot({ job, children }: { job: RowJob; children: ReactNode }) {
	const { view, control, now, host } = useJobs()
	const { cmd, paused } = view(job)
	if (cmd?.kind === 'waiting' && (cmd.p.action === 'pause' || cmd.p.action === 'resume')) {
		return (
			<span>
				<span className={paused ? 'line-through' : undefined}>{job.schedule}</span>
				<span className={SUB}>
					waiting on {host} · sent {formatAge((now - cmd.p.sentAt) * 1000)} ago
				</span>
			</span>
		)
	}
	if (!paused) return <>{children}</>
	const by =
		cmd?.kind === 'pausing-done' || job.pausedBy === 'owner'
			? control.owner
				? 'you'
				: 'the owner'
			: null
	const at = cmd?.kind === 'pausing-done' ? (cmd.p.reply?.at ?? null) : job.pausedAt
	const reason = cmd?.kind === 'pausing-done' ? (cmd.p.reason ?? null) : job.pausedReason
	const note =
		job.pausedBy === 'usage' && cmd?.kind !== 'pausing-done'
			? 'paused for usage'
			: by
				? `paused by ${by}${at ? `, ${formatAge((now - at) * 1000)} ago` : ''}${reason ? ` · ${reason}` : ''}`
				: null
	return (
		<span>
			<span className="text-muted-foreground line-through">{job.schedule}</span>
			{note ? <span className={SUB}>{note}</span> : null}
		</span>
	)
}

/** The Last run cell: the newest command's state when there is one, else the usual cell. */
export function JobLastRunSlot({ job, children }: { job: RowJob; children: ReactNode }) {
	const { view, host, now, control, dismiss, open, retry } = useJobs()
	const { cmd } = view(job)
	if (!cmd) return <>{children}</>
	const last = job.lastRun ? ` · last run exit ${job.lastRun.exit}` : ''
	const sentAgo = (p: Pending) => `${formatAge((now - p.sentAt) * 1000)} ago`
	const buzzLink = control.buzzUrl ? (
		<>
			{' · '}
			<a href={control.buzzUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
				Open in Buzz
			</a>
		</>
	) : null

	switch (cmd.kind) {
		case 'waiting':
			if (cmd.p.action === 'pause' || cmd.p.action === 'resume') return <>{children}</>
			return (
				<span className="block space-y-1">
					<span className={cn(PILL, VIOLET)}>
						<LoaderCircle className={cn('size-3', spin)} aria-hidden />
						Waiting on {host}
					</span>
					<span className={SUB}>
						{ACTION_WORD[cmd.p.action]} sent by you, {sentAgo(cmd.p)}
						{last}
					</span>
				</span>
			)
		case 'no-reply':
			return (
				<span className="block space-y-1">
					<span className={cn(PILL, 'border-warning/30 bg-warning/10 text-warning')}>
						<TriangleAlert className="size-3" aria-hidden />
						No reply
					</span>
					<span className={SUB}>
						{host} silent {formatAge((now - cmd.p.sentAt) * 1000)} after {ACTION_WORD[cmd.p.action]}{' '}
						sent ·{' '}
						<button type="button" className={LINK} onClick={() => retry(job, cmd.p.action)}>
							Retry
						</button>
						{buzzLink} ·{' '}
						<button type="button" className={LINK} onClick={() => dismiss(job.label)}>
							Dismiss
						</button>
					</span>
				</span>
			)
		case 'failed':
			return (
				<span className="block space-y-1">
					<span className={cn(PILL, 'border-destructive/30 bg-destructive/10 text-destructive')}>
						<CircleAlert className="size-3" aria-hidden />
						{FAILED_PILL[cmd.p.action]}
					</span>
					<span className="block font-mono text-xs break-words text-muted-foreground">
						{cmd.why}
					</span>
					<span className={SUB}>
						<button type="button" className={LINK} onClick={() => retry(job, cmd.p.action)}>
							Retry
						</button>
						{' · '}
						<button type="button" className={LINK} onClick={() => dismiss(job.label)}>
							Dismiss
						</button>
					</span>
				</span>
			)
		case 'running': {
			const since = formatAge((now - (cmd.p.reply?.at ?? now)) * 1000)
			return (
				<span className="block space-y-1">
					<span className={cn(PILL, 'border-success/30 bg-success/10 text-success')}>
						{cmd.spinning ? (
							<>
								<LoaderCircle className={cn('size-3', spin)} aria-hidden />
								Running · {since}
							</>
						) : (
							`Started ${since} ago`
						)}
					</span>
					<span className={SUB}>
						{host} confirmed {since} ago
						{last}
					</span>
				</span>
			)
		}
		case 'dry-ready':
			return (
				<span className="block space-y-1">
					<button
						type="button"
						className={cn(LINK, 'text-xs')}
						onClick={() => open({ kind: 'dry-run', job, id: cmd.p.id })}
					>
						Dry run ready · View
					</button>
					<span className="block">{children}</span>
				</span>
			)
		default:
			return <>{children}</>
	}
}

// ---------------------------------------------------------------- the actions

type Item = {
	key: string
	icon: typeof Play
	label: string
	hint?: string
	phoneHint?: string
	disabled: boolean
	onSelect: () => void
}

const copyLabel = async (label: string) => {
	try {
		await navigator.clipboard.writeText(label)
		toast.success('Copied the launchctl label.')
	} catch {
		toast.error("Couldn't copy. Select the label under Label in the row and copy it by hand.")
	}
}

/** Resume, the actions menu, and on a phone a bottom sheet with the same actions. */
export function JobActions({ job, status }: { job: RowJob; status: ReactNode }) {
	const { control, lock, send, open, view } = useJobs()
	const [sheet, setSheet] = useState(false)
	const { cmd, paused } = view(job)
	const locked = lock !== null
	const busy = inFlight(cmd)
	const state = actionStates({ ...asJob(job), paused }, control.hivePausedForUsage)
	const off = (a: keyof typeof state) => locked || busy || !state[a].enabled
	const resumeOk = paused && canResume({ ...asJob(job), paused }, control.hivePausedForUsage)

	const items: Item[] = [
		{
			key: 'run',
			icon: Play,
			label: 'Run now…',
			hint: state.run.why ?? undefined,
			disabled: off('run'),
			onSelect: () => open({ kind: 'run', job }),
		},
		{
			key: 'dry-run',
			icon: FlaskConical,
			label: 'Dry run…',
			hint: 'preview',
			phoneHint: 'preview, sends nothing',
			disabled: off('dry-run'),
			onSelect: () => open({ kind: 'dry-run', job, id: null }),
		},
		paused
			? {
					key: 'resume',
					icon: Play,
					label: 'Resume',
					hint: resumeOk ? undefined : (state.resume.why ?? undefined),
					disabled: off('resume') || !resumeOk,
					onSelect: () => void send(job, 'resume').then((r) => !r.ok && toast.error(r.why)),
				}
			: {
					key: 'pause',
					icon: Pause,
					label: 'Pause…',
					hint: state.pause.why ?? undefined,
					disabled: off('pause'),
					onSelect: () => open({ kind: 'pause', job }),
				},
	]
	const note = lock && lock !== 'checking' ? LOCK_NOTE[lock] : null
	const NoteIcon = lock === 'viewer' ? Lock : lock === 'no-listener' ? PlugZap : KeyRound
	const label = `Actions for ${job.name}`

	return (
		<>
			{resumeOk && !locked && !busy ? (
				<Button
					variant="outline"
					size="sm"
					className="max-md:hidden"
					onClick={() => void send(job, 'resume').then((r) => !r.ok && toast.error(r.why))}
				>
					<Play aria-hidden />
					Resume
				</Button>
			) : null}
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							variant="ghost"
							size="icon"
							className="size-9 max-md:hidden"
							aria-label={label}
						/>
					}
				>
					<Ellipsis aria-hidden />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-72">
					<DropdownMenuGroup>
						<DropdownMenuLabel className="truncate font-mono">{job.name}</DropdownMenuLabel>
						{items.map((i) => (
							<DropdownMenuItem
								key={i.key}
								disabled={i.disabled}
								aria-disabled={i.disabled}
								onClick={i.onSelect}
							>
								<i.icon aria-hidden />
								{i.label}
								{i.hint ? (
									<span className="ml-auto text-xs text-muted-foreground">{i.hint}</span>
								) : null}
							</DropdownMenuItem>
						))}
					</DropdownMenuGroup>
					<DropdownMenuSeparator />
					<DropdownMenuGroup>
						{note ? (
							<p className="flex items-start gap-2 rounded-md bg-muted/60 px-2 py-2 text-xs text-muted-foreground">
								<NoteIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
								{note}
							</p>
						) : null}
						<DropdownMenuItem onClick={() => void copyLabel(job.label)}>
							<Terminal aria-hidden />
							Copy launchctl label
						</DropdownMenuItem>
					</DropdownMenuGroup>
				</DropdownMenuContent>
			</DropdownMenu>

			<Button
				variant="ghost"
				size="icon"
				className="size-11 md:hidden"
				aria-label={label}
				onClick={() => setSheet(true)}
			>
				<Ellipsis aria-hidden />
			</Button>
			<Sheet open={sheet} onOpenChange={setSheet}>
				<SheetContent side="bottom" className="rounded-t-2xl pb-6 md:hidden">
					<SheetHeader>
						<SheetTitle className="flex items-center gap-2 font-mono">
							{job.name}
							{status}
						</SheetTitle>
						<SheetDescription>{job.purpose}</SheetDescription>
					</SheetHeader>
					<div className="flex flex-col px-2">
						{items.map((i) => (
							<button
								key={i.key}
								type="button"
								disabled={i.disabled}
								aria-disabled={i.disabled}
								onClick={() => {
									setSheet(false)
									i.onSelect()
								}}
								className="flex min-h-12 items-center gap-3 rounded-md px-3 text-left text-base disabled:opacity-50"
							>
								<i.icon className="size-5" aria-hidden />
								<span className="flex-1">{i.label}</span>
								{i.phoneHint || i.hint ? (
									<span className="text-xs text-muted-foreground">{i.phoneHint ?? i.hint}</span>
								) : null}
							</button>
						))}
						{note ? (
							<p className="mx-3 my-2 flex items-start gap-2 text-sm text-muted-foreground">
								<NoteIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
								{note}
							</p>
						) : null}
						<button
							type="button"
							onClick={() => {
								setSheet(false)
								void copyLabel(job.label)
							}}
							className="flex min-h-12 items-center gap-3 rounded-md px-3 text-left text-base"
						>
							<Terminal className="size-5" aria-hidden />
							Copy launchctl label
						</button>
					</div>
				</SheetContent>
			</Sheet>
		</>
	)
}

// ------------------------------------------------------------- the dialogs

function Facts({ rows }: { rows: [string, ReactNode][] }) {
	return (
		<dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-2 text-sm">
			{rows.map(([k, v]) => (
				<div key={k} className="contents">
					<dt className="text-muted-foreground">{k}</dt>
					<dd className="min-w-0">{v}</dd>
				</div>
			))}
		</dl>
	)
}

function Wakes({ job }: { job: RowJob }) {
	if (job.wakes.length === 0) return null
	return (
		<span className="flex flex-wrap gap-1">
			{job.wakes.map((w) => (
				<span
					key={w.name}
					className={cn(
						'inline-flex h-6 items-center rounded-full px-2 text-xs',
						w.stale ? 'border border-warning/30 bg-warning/10 text-warning' : 'bg-muted'
					)}
				>
					{w.stale ? '→ ' : ''}
					{w.name}
				</span>
			))}
		</span>
	)
}

const AMBER =
	'flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning'

function ConfirmDialog({ dialog, onClose }: { dialog: DialogState | null; onClose: () => void }) {
	const { control, host, send, open, now, pending } = useJobs()
	const [busy, setBusy] = useState(false)
	const [reason, setReason] = useState('')
	const [problem, setProblem] = useState<string | null>(null)
	const reasonId = useId()
	const kind = dialog?.kind === 'run' || dialog?.kind === 'pause' ? dialog.kind : null
	const key = dialog && kind ? `${kind}:${dialog.job.label}` : null

	// A fresh dialog starts clean.
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset on every open
	useEffect(() => {
		setReason('')
		setProblem(null)
		setBusy(false)
	}, [key])

	if (!dialog || !kind) return <Dialog open={false} />
	const { job } = dialog

	const go = async (action: JobAction) => {
		setBusy(true)
		setProblem(null)
		const r = await send(job, action, action === 'pause' ? reason : undefined)
		setBusy(false)
		if (r.ok) onClose()
		else setProblem(r.why)
	}
	const last = job.lastRun
		? `${formatAge((now - job.lastRun.at) * 1000)} ago · exit ${job.lastRun.exit}`
		: null
	const first = pending[job.label]
	const twice =
		kind === 'run' &&
		first?.action === 'run' &&
		!first.reply &&
		now - first.sentAt < LISTENER_WINDOW_S

	return (
		<Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
			<DialogContent className="sm:max-w-[520px]">
				<DialogHeader>
					<DialogTitle>
						{kind === 'run' ? 'Run ' : 'Pause '}
						<span className="font-mono">{job.name}</span>
						{kind === 'run' ? ' now?' : '?'}
					</DialogTitle>
					<DialogDescription>
						{kind === 'run'
							? `This runs the real job on ${host}, not a preview.`
							: 'Scheduled runs stop until you resume it.'}
					</DialogDescription>
				</DialogHeader>

				{kind === 'run' ? (
					<Facts
						rows={[
							...(job.purpose ? ([['Does', job.purpose]] as [string, ReactNode][]) : []),
							...(job.wakes.length
								? ([['Wakes', <Wakes key="w" job={job} />]] as [string, ReactNode][])
								: []),
							...(last ? ([['Last run', last]] as [string, ReactNode][]) : []),
							...(job.next
								? ([['Next scheduled', `${job.next} · still runs as normal`]] as [
										string,
										ReactNode,
									][])
								: []),
						]}
					/>
				) : (
					<>
						<Facts
							rows={[
								['Schedule', `${job.schedule}${job.next ? ` · ${job.next}` : ''}`],
								...(job.wakes.length
									? ([['Wakes', <Wakes key="w" job={job} />]] as [string, ReactNode][])
									: []),
								['While paused', 'Skipped runs don’t count as missed.'],
							]}
						/>
						<div className="space-y-1.5">
							<label htmlFor={reasonId} className="text-sm text-muted-foreground">
								Reason (optional, shown on the row and in the Buzz message)
							</label>
							<Input
								id={reasonId}
								value={reason}
								maxLength={REASON_MAX}
								onChange={(e) => setReason(e.target.value)}
								autoComplete="off"
							/>
						</div>
					</>
				)}

				<p className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
					{kind === 'run' ? (
						<>
							<Send className="mt-0.5 size-4 shrink-0" aria-hidden />
							<span>
								Sent to the listener on {host} as a Buzz message, signed with your extension. The
								row shows <strong className="text-foreground">waiting on {host}</strong> until the
								Mac replies.
							</span>
						</>
					) : (
						<>
							<TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
							<span>
								Pause unloads the job on {host} (
								<code className="font-mono">launchctl disable</code> +{' '}
								<code className="font-mono">bootout</code>), so it stays paused after a reboot. The
								installed plist stays, so git still matches.
							</span>
						</>
					)}
				</p>

				{control.stale ? (
					<p className={AMBER}>
						<TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
						{host} last reported {formatAge((now - control.feedAt) * 1000)} ago. If it’s asleep,
						this won’t {kind === 'run' ? 'run' : 'pause'}.
					</p>
				) : null}
				{twice ? (
					<p className={AMBER}>
						<TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
						The first command can still arrive. Running again may run the job twice.
					</p>
				) : null}
				{problem ? (
					<Alert variant="destructive">
						<TriangleAlert aria-hidden />
						<AlertTitle>Not sent.</AlertTitle>
						<AlertDescription>{problem}</AlertDescription>
					</Alert>
				) : null}

				<DialogFooter className="sm:justify-between">
					{kind === 'run' ? (
						<Button
							variant="outline"
							disabled={busy}
							onClick={() => open({ kind: 'dry-run', job, id: null })}
						>
							<FlaskConical aria-hidden />
							Dry run first
						</Button>
					) : (
						<span />
					)}
					<span className="flex gap-2 max-sm:flex-col-reverse">
						<Button variant="outline" disabled={busy} onClick={onClose}>
							Cancel
						</Button>
						<Button disabled={busy} onClick={() => void go(kind)}>
							{busy ? (
								<LoaderCircle className={spin} aria-hidden />
							) : kind === 'run' ? (
								<Play aria-hidden />
							) : (
								<Pause aria-hidden />
							)}
							{busy ? 'Waiting for your signer…' : kind === 'run' ? 'Run now' : 'Pause job'}
						</Button>
					</span>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

function DryRunDialog({
	dialog,
	onClose,
	onStarted,
}: {
	dialog: Extract<DialogState, { kind: 'dry-run' }> | null
	onClose: () => void
	onStarted: (id: string) => void
}) {
	const { host, send, open, pending, markSeen, now, control } = useJobs()
	const [problem, setProblem] = useState<string | null>(null)
	const started = useRef<string | null>(null)
	const job = dialog?.job
	const needsSend = dialog !== null && dialog.id === null

	// Opening it asks the extension to sign at once, one command per opening.
	useEffect(() => {
		if (!dialog || !needsSend) return
		const mark = `${dialog.job.label}`
		if (started.current === mark) return
		started.current = mark
		setProblem(null)
		void send(dialog.job, 'dry-run').then((r) => {
			if (r.ok) onStarted(r.id)
			else setProblem(r.why)
		})
	}, [dialog, needsSend, send, onStarted])
	useEffect(() => {
		if (!dialog) started.current = null
	}, [dialog])

	if (!dialog || !job) return <Dialog open={false} />
	const p = dialog.id ? pending[job.label] : undefined
	const mine = p && p.id === dialog.id ? p : undefined
	const cmd = rowCommand(mine, now, control.feedAt)
	const reply = mine?.reply

	const close = () => {
		if (mine?.reply) markSeen(job.label)
		onClose()
	}

	let body: ReactNode
	if (problem) {
		body = (
			<Alert variant="destructive">
				<TriangleAlert aria-hidden />
				<AlertTitle>Not sent.</AlertTitle>
				<AlertDescription>{problem}</AlertDescription>
			</Alert>
		)
	} else if (!mine) {
		body = (
			<p className="flex items-center gap-2 text-sm text-muted-foreground">
				<LoaderCircle className={cn('size-4', spin)} aria-hidden />
				Waiting for your signer…
			</p>
		)
	} else if (reply && !reply.ok) {
		body = (
			<Alert variant="destructive">
				<TriangleAlert aria-hidden />
				<AlertTitle>No dry run.</AlertTitle>
				<AlertDescription className="font-mono break-words">{reply.why}</AlertDescription>
			</Alert>
		)
	} else if (reply?.ok) {
		body = (
			<div className="space-y-2">
				{reply.output ? (
					<pre className="max-h-80 overflow-auto rounded-md bg-muted px-3 py-2 font-mono text-xs whitespace-pre-wrap break-words">
						{reply.output}
					</pre>
				) : (
					<p className="text-sm text-muted-foreground">
						The job printed nothing. It has nothing to do right now.
					</p>
				)}
				{reply.cut ? <p className="text-xs text-muted-foreground">Output cut at 4 KB</p> : null}
			</div>
		)
	} else if (cmd?.kind === 'no-reply') {
		body = (
			<p className={AMBER}>
				<TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
				{host} hasn’t replied yet. Closing this keeps waiting; the row shows the result when it
				lands.
			</p>
		)
	} else {
		body = (
			<p className="flex items-center gap-2 text-sm text-muted-foreground">
				<LoaderCircle className={cn('size-4', spin)} aria-hidden />
				Waiting on {host}…
			</p>
		)
	}

	return (
		<Dialog open onOpenChange={(o) => !o && close()}>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>
						Dry run · <span className="font-mono">{job.name}</span>
					</DialogTitle>
					<DialogDescription>What the job would do right now. Nothing is sent.</DialogDescription>
				</DialogHeader>
				{body}
				<DialogFooter>
					<Button variant="outline" onClick={close}>
						Close
					</Button>
					<Button
						disabled={job.paused}
						onClick={() => {
							close()
							open({ kind: 'run', job })
						}}
					>
						<Play aria-hidden />
						Run now
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

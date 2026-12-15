// Jobs page, phase 2 (#108): the pure rules behind the row actions. What locks
// them, what a command in flight looks like, and how a listener reply reads.
// No React and no I/O, so it tests without mocks. DESIGN.md → Jobs is the spec.

import type { JobAction } from './jobs-command'
import type { Job } from './jobs-parse'

/** The part of a job the pause rules read. */
export type PauseView = Pick<
	Job,
	'label' | 'name' | 'paused' | 'pausedBy' | 'pausedAt' | 'pausedReason'
>

/** The Nostr extension, as the poster reports it. */
export type SignerState = 'checking' | 'ready' | 'none' | 'mismatch'

/** Why the actions are off. The first that applies wins. */
export type Lock = 'viewer' | 'no-listener' | 'no-signer' | 'checking'

export function lockReason(opts: {
	owner: boolean
	channelSet: boolean
	signer: SignerState
}): Lock | null {
	if (!opts.owner) return 'viewer'
	if (!opts.channelSet) return 'no-listener'
	if (opts.signer === 'none' || opts.signer === 'mismatch') return 'no-signer'
	if (opts.signer === 'checking') return 'checking'
	return null
}

export const LOCK_PILL: Record<Exclude<Lock, 'checking'>, string> = {
	viewer: 'Viewer · run and pause are admin-only',
	'no-listener': 'Actions not connected',
	'no-signer': 'Actions need your Nostr extension',
}

export const LOCK_NOTE: Record<Exclude<Lock, 'checking'>, string> = {
	viewer: 'Admin only. Sign in as the hive owner to run or pause jobs.',
	'no-listener':
		"The Mac isn't taking commands yet. Actions turn on once its listener runs and `JOBS_CONTROL_CHANNEL` is set.",
	'no-signer': "Open this page in a browser with the Nostr extension that holds the owner's key.",
}

/** Nothing reports when a job ends, so "Running" stops spinning after this. */
export const RUNNING_S = 60
/** A command with no reply after this reads "No reply". */
export const NO_REPLY_S = 120
/** The listener ignores a command older than this (jobs-listener.md). */
export const LISTENER_WINDOW_S = 300
/** A stored command is forgotten after a day. */
export const KEEP_S = 24 * 3600
/** The listener caps a dry run's output here. */
export const OUTPUT_MAX_BYTES = 4096

export type Reply =
	| { ok: true; at: number; output: string; cut: boolean }
	| { ok: false; at: number; why: string }

/** A command this browser sent. Stored so a reload keeps it. */
export type Pending = {
	/** The signed event's id; replies carry it in an `e` tag. */
	id: string
	action: JobAction
	job: string
	reason?: string
	sentAt: number
	reply?: Reply
	/** Dry run only: the owner has opened the result. */
	seen?: boolean
}

/** What a listener reply says, or null when it isn't one for this command. */
export function parseReply(
	content: string,
	p: Pick<Pending, 'action' | 'job'>,
	at: number
): Reply | null {
	const ok = `ok ${p.action} ${p.job}`
	const failed = `failed ${p.action} ${p.job}`
	const newline = content.indexOf('\n')
	const head = (newline === -1 ? content : content.slice(0, newline)).trimEnd()
	if (head === ok) {
		const output = newline === -1 ? '' : content.slice(newline + 1).trim()
		const bytes = new TextEncoder().encode(output).length
		return { ok: true, at, output, cut: bytes >= OUTPUT_MAX_BYTES }
	}
	if (head === failed || head.startsWith(`${failed}:`)) {
		const why = head.slice(failed.length).replace(/^:\s*/, '').trim()
		return { ok: false, at, why: why || 'No reason given.' }
	}
	return null
}

export type RowCommand =
	| { kind: 'waiting'; p: Pending }
	| { kind: 'no-reply'; p: Pending }
	| { kind: 'failed'; p: Pending; why: string }
	| { kind: 'running'; p: Pending; spinning: boolean }
	| { kind: 'pausing-done'; p: Pending }
	| { kind: 'resumed'; p: Pending }
	| { kind: 'dry-ready'; p: Pending }

/**
 * What the row shows for its command, or null for nothing. `feedAt` is when
 * the Mac last published jobs.json: a confirmed run, pause or resume clears
 * with the first feed published after the reply.
 */
export function rowCommand(p: Pending | undefined, now: number, feedAt: number): RowCommand | null {
	if (!p) return null
	if (now - p.sentAt > KEEP_S) return null
	const r = p.reply
	if (!r) {
		return now - p.sentAt >= NO_REPLY_S ? { kind: 'no-reply', p } : { kind: 'waiting', p }
	}
	if (!r.ok) return { kind: 'failed', p, why: r.why }
	if (p.action === 'dry-run') return p.seen ? null : { kind: 'dry-ready', p }
	if (feedAt > r.at) return null
	if (p.action === 'run') return { kind: 'running', p, spinning: now - r.at < RUNNING_S }
	if (p.action === 'pause') return { kind: 'pausing-done', p }
	return { kind: 'resumed', p }
}

/** The job as the row shows it: a confirmed pause or resume wins until the feed catches up. */
export function effectiveJob<T extends PauseView>(job: T, cmd: RowCommand | null): T {
	if (cmd?.kind === 'pausing-done' && !job.paused) {
		return {
			...job,
			paused: true,
			pausedBy: 'owner',
			pausedAt: cmd.p.reply?.at ?? null,
			pausedReason: cmd.p.reason ?? null,
		}
	}
	if (cmd?.kind === 'resumed' && job.paused) {
		return { ...job, paused: false, pausedBy: null, pausedAt: null, pausedReason: null }
	}
	return job
}

/** True while a signed command waits on the Mac: the row's menu and Resume are off. */
export const inFlight = (cmd: RowCommand | null) => cmd?.kind === 'waiting'

/** Resume is shown unless the hive paused the job for usage. */
export function canResume(
	job: Pick<Job, 'paused' | 'pausedBy'>,
	hivePausedForUsage: boolean
): boolean {
	if (!job.paused) return false
	if (job.pausedBy === 'usage') return false
	if (job.pausedBy === null && hivePausedForUsage) return false
	return true
}

/** The listener's own job can't be paused from the dashboard. */
export const LISTENER_NAME = 'jobs-listener'
export const isListenerJob = (job: Pick<Job, 'name' | 'label'>) =>
	job.name === LISTENER_NAME || job.label.endsWith(`.${LISTENER_NAME}`)

export type ActionState = { enabled: boolean; why: string | null }

/** Whether each menu action works for this job right now. */
export function actionStates(
	job: PauseView,
	hivePausedForUsage: boolean
): Record<'run' | 'dry-run' | 'pause' | 'resume', ActionState> {
	const on: ActionState = { enabled: true, why: null }
	return {
		run: job.paused ? { enabled: false, why: 'Resume it first' } : on,
		'dry-run': on,
		pause: isListenerJob(job)
			? { enabled: false, why: 'Pausing this would cut the dashboard off from the Mac.' }
			: on,
		resume: canResume(job, hivePausedForUsage)
			? on
			: { enabled: false, why: 'The hive paused this for usage. It comes back by itself.' },
	}
}

// --- storage ---------------------------------------------------------------

export const STORE_KEY = 'buzz-dashboard:jobs-pending:v1'

/** One command per job, by launchd label. */
export type PendingMap = Record<string, Pending>

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads the stored map, dropping anything that isn't a command or is a day old. */
export function readStored(raw: string | null, now: number): PendingMap {
	if (!raw) return {}
	let data: unknown
	try {
		data = JSON.parse(raw)
	} catch {
		return {}
	}
	if (!isRecord(data)) return {}
	const out: PendingMap = {}
	for (const [label, v] of Object.entries(data)) {
		if (!isRecord(v)) continue
		const { id, action, job, reason, sentAt, reply, seen } = v
		if (typeof id !== 'string' || typeof job !== 'string' || typeof sentAt !== 'number') continue
		if (action !== 'run' && action !== 'dry-run' && action !== 'pause' && action !== 'resume')
			continue
		if (now - sentAt > KEEP_S) continue
		out[label] = {
			id,
			action,
			job,
			sentAt,
			...(typeof reason === 'string' ? { reason } : {}),
			...(seen === true ? { seen: true } : {}),
			...(isRecord(reply) && typeof reply['at'] === 'number'
				? reply['ok'] === true
					? {
							reply: {
								ok: true as const,
								at: reply['at'],
								output: typeof reply['output'] === 'string' ? reply['output'] : '',
								cut: reply['cut'] === true,
							},
						}
					: {
							reply: {
								ok: false as const,
								at: reply['at'],
								why: typeof reply['why'] === 'string' ? reply['why'] : '',
							},
						}
				: {}),
		}
	}
	return out
}

// --- words -------------------------------------------------------------------

/** The host's short name: the part before " · ", or "the Mac" when the feed has none. */
export function hostName(host: string): string {
	const short = host.split(' · ')[0]?.trim()
	return short && short !== 'Mac' ? short : 'the Mac'
}

export const ACTION_WORD: Record<JobAction, string> = {
	run: 'run',
	'dry-run': 'dry run',
	pause: 'pause',
	resume: 'resume',
}

/** The failed-reply pill. */
export const FAILED_PILL: Record<JobAction, string> = {
	run: "Didn't run",
	'dry-run': 'No dry run',
	pause: "Didn't pause",
	resume: "Didn't resume",
}

// Jobs commands (#108, phase 2): run, dry run, pause and resume a hive job on
// the Mac. The dashboard can't reach launchd, so the owner's browser signs one
// Buzz message and a listener on the Mac acts on it. This file is the wire
// format, shared by the browser (builds it), the server (checks it before the
// relay) and, as a spec, the listener (docs/jobs-listener.md).
//
// Pure and free of Node imports.

export const JOBS_CMD_KIND = 9
export const JOB_ACTIONS = ['run', 'dry-run', 'pause', 'resume'] as const
export type JobAction = (typeof JOB_ACTIONS)[number]

export const REASON_MAX = 200
/** `xyz.buzz.fizz.<name>`: only the hive's own launchd labels. */
export const JOB_LABEL = /^xyz\.buzz\.fizz\.[a-z0-9][a-z0-9-]{0,63}$/
const NONCE = /^[0-9a-f-]{8,64}$/
const CHANNEL_ID = /^[A-Za-z0-9._:-]{1,128}$/

export type JobCommand = {
	action: JobAction
	/** launchd label, e.g. "xyz.buzz.fizz.label-watch". */
	job: string
	/** Optional, shown on the row and in the message. Pause only. */
	reason?: string
	nonce: string
}

export type EventTemplate = {
	kind: number
	created_at: number
	tags: string[][]
	content: string
}

const hasControl = (text: string) =>
	[...text].some((ch) => {
		const c = ch.charCodeAt(0)
		return c < 0x20 || c === 0x7f
	})

/** Why a command can't be sent, or null when it can. */
export function commandProblem(c: JobCommand): string | null {
	if (!JOB_ACTIONS.includes(c.action)) return 'unknown action'
	if (!JOB_LABEL.test(c.job)) return 'not a hive job label'
	if (!NONCE.test(c.nonce)) return 'bad nonce'
	if (c.reason !== undefined) {
		if (c.action !== 'pause') return 'only a pause takes a reason'
		if (c.reason.length > REASON_MAX) return `keep the reason under ${REASON_MAX} characters`
		if (hasControl(c.reason)) return "the reason can't hold line breaks or tabs"
	}
	return null
}

/** The message text people read in Buzz; the tags are what the listener trusts. */
export const commandText = (c: JobCommand) =>
	`jobs ${c.action} ${c.job}${c.reason?.trim() ? `: ${c.reason.trim()}` : ''}`

export const commandTemplate = (channelId: string, c: JobCommand, now: number): EventTemplate => ({
	kind: JOBS_CMD_KIND,
	created_at: now,
	tags: [
		['h', channelId],
		['jobs-cmd', c.action],
		['job', c.job],
		['nonce', c.nonce],
	],
	content: commandText({ ...c, reason: c.reason?.trim() || undefined }),
})

/** The command in a signed event's tags, or why it isn't one. */
export function parseCommand(e: {
	kind: number
	tags: string[][]
	content: string
}): { command: JobCommand; channelId: string } | { error: string } {
	if (e.kind !== JOBS_CMD_KIND) return { error: 'not a jobs command' }
	const tags = new Map<string, string>()
	for (const t of e.tags) {
		if (t.length !== 2 || typeof t[0] !== 'string' || typeof t[1] !== 'string')
			return { error: 'every tag is a name and one value' }
		if (tags.has(t[0])) return { error: `the ${t[0]} tag appears twice` }
		if (!['h', 'jobs-cmd', 'job', 'nonce'].includes(t[0]))
			return { error: `unexpected ${t[0]} tag` }
		tags.set(t[0], t[1])
	}
	for (const n of ['h', 'jobs-cmd', 'job', 'nonce']) {
		if (!tags.has(n)) return { error: `missing the ${n} tag` }
	}
	const channelId = tags.get('h') ?? ''
	if (!CHANNEL_ID.test(channelId)) return { error: 'h must be a channel id' }
	const action = tags.get('jobs-cmd') as JobAction
	const job = tags.get('job') ?? ''
	const prefix = `jobs ${action} ${job}`
	if (!e.content.startsWith(prefix)) return { error: 'content must name the command' }
	const rest = e.content.slice(prefix.length)
	let reason: string | undefined
	if (rest !== '') {
		if (!rest.startsWith(': ')) return { error: 'content must name the command' }
		reason = rest.slice(2)
		if (!reason.trim() || reason !== reason.trim()) return { error: 'bad reason' }
	}
	const command: JobCommand = { action, job, nonce: tags.get('nonce') ?? '', reason }
	if (reason === undefined) delete command.reason
	const problem = commandProblem(command)
	return problem ? { error: problem } : { command, channelId }
}

/**
 * Why a signed event isn't a jobs command for `channelId` (the configured
 * control channel), or null when it is. `jobs` is the labels in the live feed:
 * a command for a job the Mac doesn't publish is refused.
 */
export function commandEventProblem(
	e: { kind: number; tags: string[][]; content: string },
	channelId: string,
	jobs: string[]
): string | null {
	const parsed = parseCommand(e)
	if ('error' in parsed) return parsed.error
	if (parsed.channelId !== channelId) return 'not the jobs control channel'
	if (!jobs.includes(parsed.command.job)) return 'not a job the Mac publishes'
	return null
}

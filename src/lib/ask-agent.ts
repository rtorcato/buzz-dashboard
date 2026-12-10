// Ask an agent (#246): the pure rules behind the panel. Who can be asked, where
// the message would post, and the text that goes out. Nothing here touches the
// network; the panel only builds a message and, until owner signing lands
// (#245), hands it to Buzz as a link.

export type AskPresence = 'online' | 'busy' | 'offline'

export type AskAgent = {
	name: string
	picture: string | null
	presence: AskPresence
	/** Tasks in flight, for the busy dot. Absent when the dashboard can't tell. */
	tasks?: number
	/** Unix seconds of the newest message, or null. */
	lastSeenAt: number | null
	/** The channel the agent posts in most. */
	home: string | null
	/** Hex keys, the current one first. Needed to mention and to recognise replies. */
	pubkeys?: string[]
}

export type AskKind = 'issue' | 'pr' | 'release' | 'gate'

/** The item the question is about. The chip shows it and can be removed. */
export type AskContext = {
	repo: string
	number: number
	kind: AskKind
	/** The item's own label, e.g. "Blocked". */
	label?: string
	title: string
	url: string
	/** Names linked to the item (author, blocker, reviewer), best guess first. */
	people?: string[]
}

const short = (repo: string) => repo.split('/').pop() ?? repo

export const contextRef = (c: AskContext) => `${short(c.repo)} #${c.number}`

/** Linked people first, then everyone else by name; offline agents sink. */
export function orderAgents(agents: AskAgent[], suggested: string[] = []): AskAgent[] {
	const rank = (a: AskAgent) => {
		const i = suggested.findIndex((n) => n.toLowerCase() === a.name.toLowerCase())
		return i === -1 ? suggested.length : i
	}
	return [...agents].sort(
		(a, b) =>
			rank(a) - rank(b) ||
			Number(a.presence === 'offline') - Number(b.presence === 'offline') ||
			a.name.localeCompare(b.name)
	)
}

/** The agents in `agents` that `suggested` names, in that order. */
export function suggestedAgents(agents: AskAgent[], suggested: string[] = []): AskAgent[] {
	return suggested.flatMap((n) => {
		const hit = agents.find((a) => a.name.toLowerCase() === n.toLowerCase())
		return hit ? [hit] : []
	})
}

/** Online agents to offer when the asked one is offline. */
export const alternatives = (agents: AskAgent[], asked: string, limit = 3): AskAgent[] =>
	agents.filter((a) => a.presence === 'online' && a.name !== asked).slice(0, limit)

/**
 * Where the message posts: the item's repo channel if there is one, else the
 * asked agent's home channel. Channel names are the relay's, no leading #.
 */
export function defaultChannel(
	channels: string[],
	context: AskContext | null,
	agent: AskAgent | null
): string | null {
	if (context) {
		const repo = short(context.repo).toLowerCase()
		const hit = channels.find((c) => c.toLowerCase() === repo)
		if (hit) return hit
	}
	return agent?.home ?? null
}

/** The message text: a mention, the question, and the item as a link. */
export function composeMessage(opts: {
	agent: string
	text: string
	context: AskContext | null
}): string {
	const body = opts.text.trim()
	const link = opts.context ? `\n\n${opts.context.url}` : ''
	return `@${opts.agent} ${body}${link}`.trim()
}

/** Starter questions for the empty state. */
export function suggestions(context: AskContext | null): string[] {
	if (!context) return ['What is blocked right now?', 'What needs me today?']
	switch (context.kind) {
		case 'pr':
			return ['Is this safe to merge?', 'What is still blocking it?']
		case 'release':
			return ['Is anything blocking this release?', 'What changed since the last one?']
		case 'gate':
			return ['Why is this gate not green?', 'Who owns the next step?']
		default:
			return ['What is the status of this?', 'What is blocking it?']
	}
}

/** "5 min ago" style hint for an offline agent. */
export function lastSeenLabel(lastSeenAt: number | null, now: number): string {
	if (lastSeenAt == null) return 'not seen this week'
	const s = Math.max(0, now - lastSeenAt)
	if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
	if (s < 86400) return `${Math.round(s / 3600)} h ago`
	return `${Math.round(s / 86400)} d ago`
}

// ---------------------------------------------------------------------------
// The thread once a question is posted (#246 step 3).

/** One message in the panel's thread: the owner's, or the asked agent's. */
export type ThreadMessage = {
	id: string
	/** Unix seconds. */
	at: number
	from: 'you' | 'agent'
	text: string
}

/** Adds `m` unless its id is already there; oldest first, ties broken by id. */
export function mergeThread(messages: ThreadMessage[], m: ThreadMessage): ThreadMessage[] {
	if (messages.some((x) => x.id === m.id)) return messages
	return [...messages, m].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
}

/** A posted question the owner's browser remembers, so closing the panel loses nothing. */
export type StoredThread = {
	root: string
	channelId: string
	channel: string
	agent: string
	/** Unix seconds the question went out. */
	at: number
	text: string
}

const HEX64 = /^[0-9a-f]{64}$/

/** localStorage key: one thread per item and agent. */
export const threadKey = (context: AskContext | null, agent: string) =>
	`ask-thread:${context ? context.url : 'none'}:${agent.toLowerCase()}`

/** The stored thread, or null for anything that isn't exactly one. */
export function parseStoredThread(raw: string | null): StoredThread | null {
	if (!raw) return null
	try {
		const v = JSON.parse(raw) as Partial<StoredThread>
		if (
			typeof v.root === 'string' &&
			HEX64.test(v.root) &&
			typeof v.channelId === 'string' &&
			typeof v.channel === 'string' &&
			typeof v.agent === 'string' &&
			typeof v.at === 'number' &&
			Number.isFinite(v.at) &&
			typeof v.text === 'string'
		) {
			return {
				root: v.root,
				channelId: v.channelId,
				channel: v.channel,
				agent: v.agent,
				at: v.at,
				text: v.text.slice(0, 4000),
			}
		}
	} catch {
		// fall through
	}
	return null
}

/** Whether a stored thread is still worth reopening: threads older than a week are dropped. */
export const threadFresh = (t: StoredThread, now: number) => now - t.at < 7 * 86_400

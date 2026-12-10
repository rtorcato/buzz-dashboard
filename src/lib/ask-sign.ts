// Ask an agent, real posting (#246 step 3, build plan in #245). The pure rules
// for the events the panel signs: a kind 9 message in a channel, a relay
// AUTH and nothing else. The owner's NIP-07 extension signs them in the
// browser; the dashboard server never sees the text or the reply.
//
// Free of Node imports: the browser builds the events and the tests check the
// same rules.

import type { EventTemplate } from './channel-admin'
import { CHANNEL_ID } from './channel-admin'

/** Chat message (NIP-29 group chat, `build_message` in buzz-sdk). */
export const MESSAGE_KIND = 9
/** NIP-42 relay AUTH. */
export const AUTH_KIND = 22242

/**
 * The only kinds this panel may ask the owner's signer for. Every send starts
 * from a key press; nothing here can sign a channel change, a profile or an
 * agent config.
 */
export const ALLOWED_KINDS: readonly number[] = [MESSAGE_KIND, AUTH_KIND]

/** The relay's content cap for a message, in bytes. */
export const MESSAGE_MAX_BYTES = 64 * 1024
/** The relay's cap on `p` tags in one message. */
export const MENTIONS_MAX = 50

const HEX64 = /^[0-9a-f]{64}$/

/** Thrown with a sentence the owner can act on. */
export class AskSignError extends Error {}

/** Throws unless the panel may ask the signer for `kind`. */
export function assertAllowedKind(kind: number): void {
	if (!ALLOWED_KINDS.includes(kind)) {
		throw new AskSignError(`The panel can't sign a kind ${kind} event.`)
	}
}

/** Where in a thread a message goes: the root, and the parent when it isn't the root. */
export type ThreadRef = { root: string; parent?: string }

/**
 * A kind 9 message for `channel` (the relay's channel id, not its name).
 * `mentions` are hex pubkeys. A `thread` makes it a reply (NIP-10 markers, as
 * `thread_tags` in buzz-sdk): a reply to the root carries one `reply` marker,
 * a reply to a reply carries `root` and `reply`.
 */
export function messageTemplate(opts: {
	channel: string
	text: string
	mentions?: string[]
	thread?: ThreadRef | null
	now: number
}): EventTemplate {
	if (!CHANNEL_ID.test(opts.channel)) {
		throw new AskSignError("That channel isn't one the relay knows.")
	}
	if (!opts.text.trim()) throw new AskSignError('Write a message first.')
	if (new TextEncoder().encode(opts.text).length > MESSAGE_MAX_BYTES) {
		throw new AskSignError('That message is too long for Buzz. Shorten it.')
	}
	const mentions = [...new Set(opts.mentions ?? [])]
	if (mentions.length > MENTIONS_MAX) {
		throw new AskSignError(`A message can mention at most ${MENTIONS_MAX} people.`)
	}
	if (!mentions.every((m) => HEX64.test(m))) {
		throw new AskSignError("One of the people to mention doesn't have a valid key.")
	}
	const tags: string[][] = [['h', opts.channel], ...mentions.map((p) => ['p', p])]
	const t = opts.thread
	if (t) {
		if (!HEX64.test(t.root) || (t.parent !== undefined && !HEX64.test(t.parent))) {
			throw new AskSignError("That thread's id isn't valid.")
		}
		if (t.parent && t.parent !== t.root) {
			tags.push(['e', t.root, '', 'root'], ['e', t.parent, '', 'reply'])
		} else {
			tags.push(['e', t.root, '', 'reply'])
		}
	}
	const template = { kind: MESSAGE_KIND, created_at: opts.now, tags, content: opts.text }
	assertAllowedKind(template.kind)
	return template
}

/** The NIP-42 answer to a relay's AUTH challenge. */
export function authTemplate(relay: string, challenge: string, now: number): EventTemplate {
	const template = {
		kind: AUTH_KIND,
		created_at: now,
		tags: [
			['relay', relay],
			['challenge', challenge],
		],
		content: '',
	}
	assertAllowedKind(template.kind)
	return template
}

/** How far before the question to look, so a browser clock running ahead hides nothing. */
export const REPLY_SKEW_SECONDS = 300

/** The REQ filter for replies in one thread, from the moment the question went out. */
export const replyFilter = (channel: string, root: string, since: number) => ({
	kinds: [MESSAGE_KIND],
	'#h': [channel],
	'#e': [root],
	since: Math.max(0, since - REPLY_SKEW_SECONDS),
})

/** The channel id for a channel name, from the relay's id → name map. */
export function channelIdFor(channels: Record<string, string>, name: string): string | null {
	const hit = Object.entries(channels).find(([, n]) => n === name)
	return hit ? hit[0] : null
}

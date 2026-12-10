'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
	type AskAgent,
	type AskContext,
	composeMessage,
	defaultChannel,
	mergeThread,
	parseStoredThread,
	type StoredThread,
	type ThreadMessage,
	threadFresh,
	threadKey,
} from '@/lib/ask-agent'
import { AskSignError, channelIdFor, messageTemplate, replyFilter } from '@/lib/ask-sign'
import type { Poster } from './ask-poster'

// The thread behind the Ask an agent panel (#246 step 3): the question the
// owner signed, the agent's replies as they arrive, and follow-ups in the same
// thread. The root id is kept in this browser's localStorage so closing the
// panel loses nothing; the thread itself lives in Buzz.

export type ThreadState = {
	root: string
	channel: string
	channelId: string
	/** Unix seconds the question went out. */
	startedAt: number
	messages: ThreadMessage[]
	/** A sentence about a dropped reply stream, or null. */
	problem: string | null
}

const now = () => Math.floor(Date.now() / 1000)

const read = (key: string): StoredThread | null => {
	try {
		return parseStoredThread(localStorage.getItem(key))
	} catch {
		return null
	}
}
const write = (key: string, t: StoredThread) => {
	try {
		localStorage.setItem(key, JSON.stringify(t))
	} catch {
		// Private mode or a full store: the thread just won't reopen.
	}
}

/** The channel the owner's Share goes to: the item's repo channel, with its relay id. */
export function shareChannelFor(
	channels: string[],
	context: AskContext | null,
	channelIds: Record<string, string>
): { id: string; name: string } | null {
	const name = defaultChannel(channels, context, null)
	const id = name ? channelIdFor(channelIds, name) : null
	return name && id ? { id, name } : null
}

export function useAskThread(opts: {
	poster: Poster
	context: AskContext | null
	/** Null while a Your AI entry is picked: no Buzz thread then. */
	agent: AskAgent | null
	/** The channel name the first message posts to. */
	target: string | null
	channelIds: Record<string, string>
	ownerPubkey: string | null
	text: string
	onSent: () => void
}) {
	const { poster, context, agent, target, channelIds, ownerPubkey, text, onSent } = opts
	const [thread, setThread] = useState<ThreadState | null>(null)
	const [sending, setSending] = useState(false)
	const stop = useRef<(() => void) | null>(null)
	const agentName = agent?.name ?? null
	const agentKeys = (agent?.pubkeys ?? []).join(',')
	const key = agentName ? threadKey(context, agentName) : null
	const ready = poster.state === 'ready'
	const { listen } = poster

	const follow = useCallback(
		async (t: StoredThread, keys: string[], isLive: () => boolean) => {
			try {
				const off = await listen(
					replyFilter(t.channelId, t.root, t.at),
					(e) => {
						const mine = e.pubkey === ownerPubkey
						if (!mine && !keys.includes(e.pubkey)) return
						setThread((cur) =>
							cur && cur.root === t.root
								? {
										...cur,
										problem: null,
										messages: mergeThread(cur.messages, {
											id: e.id,
											at: e.created_at,
											from: mine ? 'you' : 'agent',
											text: e.content,
										}),
									}
								: cur
						)
					},
					(status) =>
						setThread((cur) =>
							cur && cur.root === t.root
								? { ...cur, problem: status.live ? null : status.why }
								: cur
						)
				)
				if (isLive()) stop.current = off
				else off()
			} catch (e) {
				if (isLive()) {
					setThread((cur) =>
						cur && cur.root === t.root
							? {
									...cur,
									problem:
										e instanceof AskSignError ? e.message : "Can't reach Buzz for the reply.",
								}
							: cur
					)
				}
			}
		},
		[listen, ownerPubkey]
	)

	// Reopen the thread this item and agent already have, if any.
	useEffect(() => {
		stop.current?.()
		stop.current = null
		setThread(null)
		if (!ready || !key) return
		const stored = read(key)
		if (!stored || !threadFresh(stored, now())) return
		let live = true
		setThread({
			root: stored.root,
			channel: stored.channel,
			channelId: stored.channelId,
			startedAt: stored.at,
			messages: [{ id: stored.root, at: stored.at, from: 'you', text: stored.text }],
			problem: null,
		})
		void follow(stored, agentKeys ? agentKeys.split(',') : [], () => live)
		return () => {
			live = false
			stop.current?.()
			stop.current = null
		}
	}, [ready, key, agentKeys, follow])

	/** Forgets the thread and starts a new question, possibly in another channel. */
	const reset = useCallback(() => {
		stop.current?.()
		stop.current = null
		if (key) {
			try {
				localStorage.removeItem(key)
			} catch {
				// nothing stored to remove
			}
		}
		setThread(null)
	}, [key])

	const send = useCallback(async () => {
		if (!agent || !key || !text.trim() || sending) return
		const mention = agent.pubkeys?.[0]
		if (!mention) {
			toast.error(
				`The dashboard doesn't know ${agent.name}'s key. Copy the message into Buzz instead.`
			)
			return
		}
		const channel = thread?.channel ?? target
		const channelId = thread?.channelId ?? (channel ? channelIdFor(channelIds, channel) : null)
		if (!channel || !channelId) {
			toast.error('Pick a channel first. This agent has no channel the dashboard knows.')
			return
		}
		setSending(true)
		try {
			const body = composeMessage({
				agent: agent.name,
				text,
				context: thread ? null : context,
			})
			const event = await poster.post(
				messageTemplate({
					channel: channelId,
					text: body,
					mentions: [mention],
					thread: thread ? { root: thread.root } : null,
					now: now(),
				})
			)
			const typed = text.trim()
			if (thread) {
				setThread({
					...thread,
					messages: mergeThread(thread.messages, {
						id: event.id,
						at: event.created_at,
						from: 'you',
						text: typed,
					}),
				})
			} else {
				const stored: StoredThread = {
					root: event.id,
					channelId,
					channel,
					agent: agent.name,
					at: event.created_at,
					text: typed.slice(0, 4000),
				}
				write(key, stored)
				// Set the thread first so the first reply has somewhere to land.
				setThread({
					root: stored.root,
					channel,
					channelId,
					startedAt: stored.at,
					messages: [{ id: stored.root, at: stored.at, from: 'you', text: typed }],
					problem: null,
				})
				stop.current?.()
				stop.current = null
				void follow(stored, agent.pubkeys ?? [mention], () => true)
			}
			onSent()
		} catch (e) {
			toast.error(
				e instanceof AskSignError
					? e.message
					: "Couldn't post it. Your message is still in the box."
			)
		} finally {
			setSending(false)
		}
	}, [agent, key, text, sending, thread, target, channelIds, context, poster, follow, onSent])

	return { thread, sending, send, reset }
}

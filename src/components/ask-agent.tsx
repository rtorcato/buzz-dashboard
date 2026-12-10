'use client'

import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { cn } from 'cn'
import {
	Check,
	ChevronsUpDown,
	CircleAlert,
	Copy,
	ExternalLink,
	KeyRound,
	MessageSquare,
	Paperclip,
	Sparkles,
	Square,
	X,
} from 'lucide-react'
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import type { PublicAi } from '@/lib/ai-config'
import {
	type AskAgent,
	type AskContext,
	alternatives,
	composeMessage,
	contextRef,
	defaultChannel,
	lastSeenLabel,
	orderAgents,
	suggestedAgents,
	suggestions,
} from '@/lib/ask-agent'
import { AskSignError, messageTemplate } from '@/lib/ask-sign'
import { type Poster, useOwnerPoster } from './ask-poster'
import { shareChannelFor, type ThreadState, useAskThread } from './ask-thread'

// DESIGN.md → Ask an agent (#246). A right-hand sheet that turns a question
// into a message for one agent. With the owner's NIP-07 extension it signs and
// posts in this browser and shows the agent's reply in the panel (#245's plan);
// without a session the only send path is the fallback: copy the message, open
// Buzz. The server never sees the text, the reply or a key.

type Ask = {
	/** Owner only. Viewers and signed-out visitors get no entry point. */
	enabled: boolean
	open: (context?: AskContext | null) => void
}

const AskCtx = createContext<Ask>({ enabled: false, open: () => {} })
export const useAsk = () => useContext(AskCtx)

export function AskProvider({
	agents,
	ais,
	channels,
	buzzUrl,
	enabled,
	relayUrl,
	ownerPubkey,
	channelIds,
	children,
}: {
	agents: AskAgent[]
	/** The owner's own AIs (#246): no keys, only each one's last four characters. */
	ais: PublicAi[]
	/** Channel names the owner is already in. */
	channels: string[]
	buzzUrl: string | null
	enabled: boolean
	/** The relay's ws(s) address, for the owner's browser to post to. Null: no posting. */
	relayUrl: string | null
	/** The signed-in owner's hex key when they signed in with Nostr; else null. */
	ownerPubkey: string | null
	/** The relay's channel id → name. */
	channelIds: Record<string, string>
	children: ReactNode
}) {
	const [open, setOpen] = useState(false)
	const [context, setContext] = useState<AskContext | null>(null)
	const openAsk = useCallback((c?: AskContext | null) => {
		setContext(c ?? null)
		setOpen(true)
	}, [])
	const value = useMemo(() => ({ enabled, open: openAsk }), [enabled, openAsk])
	return (
		<AskCtx.Provider value={value}>
			{children}
			{enabled && (
				<Sheet open={open} onOpenChange={setOpen}>
					<SheetContent
						side="right"
						className="w-full gap-0 p-0 data-[side=right]:sm:max-w-[480px]"
						aria-label="Ask an agent"
					>
						{open && (
							<AskPanel
								// A fresh item starts a fresh question.
								key={context ? context.url : 'none'}
								agents={agents}
								ais={ais}
								channels={channels}
								buzzUrl={buzzUrl}
								relayUrl={relayUrl}
								ownerPubkey={ownerPubkey}
								channelIds={channelIds}
								initialContext={context}
							/>
						)}
					</SheetContent>
				</Sheet>
			)}
		</AskCtx.Provider>
	)
}

/** A row button. Renders nothing for anyone but the owner. */
export function AskButton({ context, className }: { context: AskContext; className?: string }) {
	const { enabled, open } = useAsk()
	if (!enabled) return null
	return (
		<Button
			variant="outline"
			size="sm"
			className={className}
			onClick={() => open(context)}
			aria-label={`Ask an agent about ${contextRef(context)}`}
		>
			<MessageSquare aria-hidden />
			Ask
		</Button>
	)
}

const DOT: Record<AskAgent['presence'], string> = {
	online: 'bg-success',
	busy: 'bg-warning',
	offline: 'bg-muted-foreground/50',
}

function Presence({ agent }: { agent: AskAgent }) {
	const label =
		agent.presence === 'busy'
			? `busy${agent.tasks ? `, ${agent.tasks} tasks` : ''}`
			: agent.presence
	return (
		<>
			<span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[agent.presence])} />
			<span className="sr-only">{label}</span>
		</>
	)
}

function AskPanel({
	agents,
	ais,
	channels,
	buzzUrl,
	relayUrl,
	ownerPubkey,
	channelIds,
	initialContext,
}: {
	agents: AskAgent[]
	ais: PublicAi[]
	channels: string[]
	buzzUrl: string | null
	relayUrl: string | null
	ownerPubkey: string | null
	channelIds: Record<string, string>
	initialContext: AskContext | null
}) {
	const [context, setContext] = useState<AskContext | null>(initialContext)
	const linked = initialContext?.people ?? []
	const ordered = useMemo(() => orderAgents(agents, linked), [agents, linked])
	const [asked, setAsked] = useState<string | null>(
		() => suggestedAgents(agents, linked)[0]?.name ?? null
	)
	// Your AI (#246): with no Buzz agent linked to the item, the default AI comes first.
	const [aiId, setAiId] = useState<string | null>(() =>
		suggestedAgents(agents, linked).length === 0 ? (ais.find((a) => a.isDefault)?.id ?? null) : null
	)
	const ai = ais.find((a) => a.id === aiId) ?? null
	const [text, setText] = useState('')
	const [pickerOpen, setPickerOpen] = useState(false)
	const [channel, setChannel] = useState<string | null>(null)
	const [copied, setCopied] = useState(false)
	const [now] = useState(() => Math.floor(Date.now() / 1000))
	const inputRef = useRef<HTMLTextAreaElement>(null)
	const poster = useOwnerPoster(relayUrl, ownerPubkey)

	const agent = agents.find((a) => a.name === asked) ?? null
	const target = channel ?? defaultChannel(channels, context, agent)
	const canPost = poster.state === 'ready'
	const { thread, sending, send, reset } = useAskThread({
		poster,
		context,
		agent: ai ? null : agent,
		target,
		channelIds,
		ownerPubkey,
		text,
		onSent: () => setText(''),
	})
	const canSend = Boolean(agent && text.trim()) && !sending

	useEffect(() => inputRef.current?.focus(), [])

	const handOff = async () => {
		if (!agent) return
		const message = composeMessage({ agent: agent.name, text, context })
		try {
			await navigator.clipboard.writeText(message)
			setCopied(true)
			toast.success('Copied. Paste it in Buzz.')
		} catch {
			toast.error("Couldn't copy. Select the text and copy it by hand.")
			return
		}
		if (buzzUrl) window.open(buzzUrl, '_blank', 'noopener,noreferrer')
	}

	return (
		<>
			<SheetHeader className="border-b px-4 py-3">
				<SheetTitle className="flex items-center gap-2 text-base">
					<MessageSquare className="size-4" aria-hidden />
					Ask an agent
				</SheetTitle>
				<SheetDescription>
					{context ? `About ${contextRef(context)}` : 'Ask anyone in the hive.'}
				</SheetDescription>
			</SheetHeader>

			<div
				className={cn(
					'flex min-h-0 flex-col gap-4 overflow-y-auto px-4 py-4',
					ai ? 'flex-none' : 'flex-1'
				)}
			>
				<AgentPicker
					agents={ordered}
					suggested={suggestedAgents(agents, linked)}
					asked={ai ? null : agent}
					ais={ais}
					askedAi={ai}
					open={pickerOpen}
					onOpen={setPickerOpen}
					onPick={(name) => {
						setAsked(name)
						setAiId(null)
						setPickerOpen(false)
						setChannel(null)
					}}
					onPickAi={(id) => {
						setAiId(id)
						setPickerOpen(false)
					}}
					now={now}
				/>

				{!ai && agent?.presence === 'busy' && (
					<p
						role="status"
						className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"
					>
						<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
						{agent.name} is busy
						{agent.tasks ? ` with ${agent.tasks} tasks` : ''}. A reply may take a while. You can
						still send.
					</p>
				)}
				{!ai && agent?.presence === 'offline' && (
					<OfflineNote agent={agent} agents={agents} now={now} onPick={setAsked} />
				)}

				{context && (
					<div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
						<Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
						<span className="min-w-0 flex-1 truncate">
							<span className="font-mono">{contextRef(context)}</span>
							{context.label ? ` · ${context.label}` : ''} · {context.title}
						</span>
						<button
							type="button"
							onClick={() => setContext(null)}
							className="rounded p-0.5 text-muted-foreground hover:text-foreground"
							aria-label="Remove the attached item"
						>
							<X className="size-3.5" aria-hidden />
						</button>
					</div>
				)}

				{ai ? null : (
					<>
						{thread ? (
							<Thread thread={thread} agent={asked ?? ''} onNew={reset} />
						) : (
							text === '' && (
								<ul className="flex flex-wrap gap-2" aria-label="Suggested questions">
									{suggestions(context).map((s) => (
										<li key={s}>
											<button
												type="button"
												onClick={() => {
													setText(s)
													inputRef.current?.focus()
												}}
												className="rounded-full border px-3 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
											>
												{s}
											</button>
										</li>
									))}
								</ul>
							)
						)}

						{!canPost && <NoSession buzzUrl={buzzUrl} state={poster.state} />}
					</>
				)}
			</div>

			{ai ? (
				<AiBody
					key={`${ai.id}:${context ? context.url : 'none'}`}
					ai={ai}
					context={context}
					buzzUrl={buzzUrl}
					poster={poster}
					shareChannel={shareChannelFor(channels, context, channelIds)}
				/>
			) : (
				<div className="space-y-2 border-t px-4 py-3">
					<p className="text-xs text-muted-foreground">
						Posts to{' '}
						{thread ? (
							// A thread stays in its channel; start a new one to pick another.
							<span className="font-mono">#{thread.channel}</span>
						) : target ? (
							<ChannelPicker channels={channels} value={target} onChange={setChannel} />
						) : (
							<span>a channel you pick in Buzz</span>
						)}{' '}
						as you, mentioning {agent ? agent.name : 'the agent'}.
					</p>
					<Textarea
						ref={inputRef}
						value={text}
						onChange={(e) => {
							setText(e.target.value)
							setCopied(false)
						}}
						onKeyDown={(e) => {
							if (canPost && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
								e.preventDefault()
								if (canSend) void send()
							}
						}}
						placeholder={
							thread
								? 'Reply in the thread…'
								: agent
									? `Ask ${agent.name}…`
									: 'Pick an agent, then ask…'
						}
						aria-label="Your question"
						className="max-h-40 min-h-20"
					/>
					{canPost ? (
						<Button className="w-full" disabled={!canSend} onClick={() => void send()}>
							{sending ? 'Posting…' : thread ? 'Reply' : `Send${agent ? ` to ${agent.name}` : ''}`}
						</Button>
					) : (
						<Button className="w-full" disabled={!canSend} onClick={handOff}>
							{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
							{copied ? 'Copied. Open Buzz again' : 'Copy link and open Buzz'}
							{buzzUrl && <ExternalLink aria-hidden />}
						</Button>
					)}
				</div>
			)}
		</>
	)
}

function AgentPicker({
	agents,
	suggested,
	asked,
	ais,
	askedAi,
	open,
	onOpen,
	onPick,
	onPickAi,
	now,
}: {
	agents: AskAgent[]
	suggested: AskAgent[]
	asked: AskAgent | null
	ais: PublicAi[]
	askedAi: PublicAi | null
	open: boolean
	onOpen: (v: boolean) => void
	onPick: (name: string) => void
	onPickAi: (id: string) => void
	now: number
}) {
	const names = new Set(suggested.map((a) => a.name))
	const row = (a: AskAgent) => (
		<li key={a.name}>
			<button
				type="button"
				role="option"
				aria-current={a.name === asked?.name ? 'true' : undefined}
				onClick={() => onPick(a.name)}
				className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
			>
				<Presence agent={a} />
				<span className="min-w-0 flex-1 truncate">{a.name}</span>
				<span className="text-xs text-muted-foreground">
					{a.presence === 'busy'
						? `busy${a.tasks ? ` · ${a.tasks}` : ''}`
						: a.presence === 'offline'
							? `offline · ${lastSeenLabel(a.lastSeenAt, now)}`
							: 'online'}
				</span>
			</button>
		</li>
	)
	return (
		<div className="space-y-1">
			<button
				type="button"
				aria-haspopup="true"
				aria-expanded={open}
				onClick={() => onOpen(!open)}
				className="flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted/50"
			>
				{askedAi ? (
					<>
						<AiTile />
						<span className="flex-1 text-left">{askedAi.name}</span>
						<span className="text-xs text-muted-foreground">Your AI</span>
					</>
				) : asked ? (
					<>
						<Presence agent={asked} />
						<span className="flex-1 text-left">{asked.name}</span>
					</>
				) : (
					<span className="flex-1 text-left text-muted-foreground">Pick an agent</span>
				)}
				<ChevronsUpDown className="size-4 text-muted-foreground" aria-hidden />
			</button>
			{open && (
				<div className="max-h-64 overflow-y-auto rounded-lg border p-1">
					{ais.length > 0 && (
						<>
							<p className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted-foreground">
								Your AI
							</p>
							<ul aria-label="Your AIs">
								{ais.map((a) => (
									<li key={a.id}>
										<button
											type="button"
											role="option"
											aria-current={a.id === askedAi?.id ? 'true' : undefined}
											onClick={() => onPickAi(a.id)}
											className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
										>
											<AiTile />
											<span className="min-w-0 flex-1 truncate">{a.name}</span>
											<span className="text-xs text-muted-foreground">
												{a.rekey ? 'enter key again' : 'private to you'}
											</span>
										</button>
									</li>
								))}
							</ul>
						</>
					)}
					<p className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted-foreground">
						Buzz agents
					</p>
					{suggested.length > 0 && (
						<>
							<p className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted-foreground">
								Suggested for this item
							</p>
							<ul aria-label="Suggested agents">{suggested.map(row)}</ul>
						</>
					)}
					<p className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted-foreground">
						Everyone
					</p>
					<ul aria-label="All agents">{agents.filter((a) => !names.has(a.name)).map(row)}</ul>
				</div>
			)}
		</div>
	)
}

function OfflineNote({
	agent,
	agents,
	now,
	onPick,
}: {
	agent: AskAgent
	agents: AskAgent[]
	now: number
	onPick: (name: string) => void
}) {
	const others = alternatives(agents, agent.name)
	return (
		<div role="status" className="space-y-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
			<p className="text-muted-foreground">
				{agent.name} is offline (last seen {lastSeenLabel(agent.lastSeenAt, now)}). The message
				waits in Buzz until they're back.
			</p>
			{others.length > 0 && (
				<p className="flex flex-wrap items-center gap-1.5">
					Ask someone online instead:
					{others.map((o) => (
						<button
							key={o.name}
							type="button"
							onClick={() => onPick(o.name)}
							className="rounded-full border px-2 py-0.5 hover:bg-muted"
						>
							{o.name}
						</button>
					))}
				</p>
			)}
		</div>
	)
}

function ChannelPicker({
	channels,
	value,
	onChange,
}: {
	channels: string[]
	value: string
	onChange: (c: string) => void
}) {
	if (channels.length === 0) return <span className="font-mono">#{value}</span>
	const list = channels.includes(value) ? channels : [value, ...channels]
	return (
		<select
			value={value}
			onChange={(e) => onChange(e.target.value)}
			aria-label="Channel to post to"
			className="rounded border bg-transparent px-1 font-mono text-xs text-foreground"
		>
			{list.map((c) => (
				<option key={c} value={c} className="bg-popover">
					#{c}
				</option>
			))}
		</select>
	)
}

function NoSession({ buzzUrl, state }: { buzzUrl: string | null; state: Poster['state'] }) {
	return (
		<div className="space-y-1 rounded-lg border border-dashed px-3 py-3 text-xs">
			<p className="flex items-center gap-2 font-medium">
				<KeyRound className="size-3.5" aria-hidden />
				{state === 'checking' ? 'Looking for your signer…' : 'No Buzz session'}
			</p>
			<p className="text-muted-foreground">
				{state === 'mismatch'
					? "Your extension holds a different key than the one you're signed in with. "
					: 'Posting from here needs your Nostr extension signed in as you, and your key stays there: the dashboard never holds it. '}
				Until then, copy the message and send it in Buzz
				{buzzUrl ? '' : ' (set BUZZ_WEB_URL to open Buzz from here)'}.
			</p>
		</div>
	)
}

function Thread({
	thread,
	agent,
	onNew,
}: {
	thread: ThreadState
	agent: string
	onNew: () => void
}) {
	const [now, setNow] = useState(() => Date.now())
	const waiting = thread.messages.at(-1)?.from === 'you'
	useEffect(() => {
		if (!waiting) return
		const t = setInterval(() => setNow(Date.now()), 1000)
		return () => clearInterval(t)
	}, [waiting])
	// The timer counts from the latest question, not the first.
	const since = thread.messages.at(-1)?.at ?? thread.startedAt
	const s = Math.max(0, Math.round((now - since * 1000) / 1000))
	return (
		<div className="space-y-2 text-sm">
			<p className="text-xs text-muted-foreground">Posted to #{thread.channel}</p>
			<ul className="space-y-2" aria-live="polite">
				{thread.messages.map((m) => (
					<li
						key={m.id}
						className={cn(
							'whitespace-pre-wrap rounded-lg px-3 py-2',
							m.from === 'you' ? 'ml-8 bg-muted' : 'border'
						)}
					>
						<span className="block text-xs font-medium">{m.from === 'you' ? 'You' : agent}</span>
						{m.text}
					</li>
				))}
			</ul>
			{waiting && (
				<p role="status" className="animate-pulse text-muted-foreground">
					{agent} is typing… <span className="tabular-nums">{s}s</span>
				</p>
			)}
			{thread.problem && (
				<p role="alert" className="text-xs text-destructive">
					{thread.problem}
				</p>
			)}
			<p className="text-xs text-muted-foreground">
				You can close this. The reply still lands in Buzz.{' '}
				<button type="button" onClick={onNew} className="underline hover:text-foreground">
					Start a new thread
				</button>
			</p>
		</div>
	)
}

/** The square mark for a Your AI entry (Buzz agents get round avatars). */
function AiTile() {
	return (
		<span
			aria-hidden
			className="grid size-5 shrink-0 place-items-center rounded-[5px] border bg-muted"
		>
			<Sparkles className="size-3" />
		</span>
	)
}

const textOf = (m: { parts: { type: string; text?: string }[] }) =>
	m.parts.map((p) => (p.type === 'text' ? (p.text ?? '') : '')).join('')

/**
 * Your AI's answer (#246): private, streamed in the panel. Nothing goes to Buzz
 * unless the owner presses Share, which posts it as the owner to the item's
 * repo channel, or copies it and opens Buzz without a signer. Output is plain text: no HTML, no remote images.
 */
function AiBody({
	ai,
	context,
	buzzUrl,
	poster,
	shareChannel,
}: {
	ai: PublicAi
	context: AskContext | null
	buzzUrl: string | null
	poster: Poster
	/** The item's repo channel, with its relay id; null when there isn't one. */
	shareChannel: { id: string; name: string } | null
}) {
	const ref = useMemo(
		() => (context ? { repo: context.repo, number: context.number, kind: context.kind } : null),
		[context]
	)
	const transport = useMemo(
		() => new DefaultChatTransport({ api: '/api/ai/chat', body: { aiId: ai.id, ref } }),
		[ai.id, ref]
	)
	const { messages, sendMessage, status, error, stop, clearError } = useChat({ transport })
	const [text, setText] = useState('')
	const [sent, setSent] = useState('')
	const [copied, setCopied] = useState(false)
	const end = useRef<HTMLDivElement>(null)
	const busy = status === 'submitted' || status === 'streaming'
	const last = [...messages].reverse().find((m) => m.role === 'assistant')
	const reply = last ? textOf(last) : ''

	// biome-ignore lint/correctness/useExhaustiveDependencies: scroll whenever the messages change
	useEffect(() => {
		end.current?.scrollIntoView?.({ block: 'end' })
	}, [messages])
	// Not reachable: the question goes back in the box so nothing is lost.
	useEffect(() => {
		if (error && sent) setText((t) => t || sent)
	}, [error, sent])

	const send = (q: string) => {
		const v = q.trim()
		if (!v || busy || ai.rekey) return
		clearError()
		setSent(v)
		setText('')
		void sendMessage({ text: v })
	}

	const share = async () => {
		const body = `${reply}${context ? `\n\n${context.url}` : ''}`
		// Signed in and the item has a channel: post it as you. Otherwise copy.
		if (poster.state === 'ready' && shareChannel) {
			try {
				await poster.post(
					messageTemplate({
						channel: shareChannel.id,
						text: body,
						now: Math.floor(Date.now() / 1000),
					})
				)
				setCopied(true)
				toast.success(`Shared to #${shareChannel.name}.`)
			} catch (e) {
				toast.error(
					e instanceof AskSignError ? e.message : "Couldn't share it. Nothing was posted."
				)
			}
			return
		}
		try {
			await navigator.clipboard.writeText(body)
			setCopied(true)
			toast.success(buzzUrl ? 'Copied. Paste it in Buzz.' : 'Copied.')
		} catch {
			toast.error("Couldn't copy. Select the text and copy it by hand.")
			return
		}
		if (buzzUrl) window.open(buzzUrl, '_blank', 'noopener,noreferrer')
	}
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(reply)
			toast.success('Copied.')
		} catch {
			toast.error("Couldn't copy. Select the text and copy it by hand.")
		}
	}

	const sees = [
		'title, labels, body and the last 20 comments',
		ai.canSeeDiffs && context?.kind === 'pr' ? 'and the PR diff' : null,
	]
		.filter(Boolean)
		.join(' ')

	return (
		<>
			<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4">
				<p className="text-xs text-muted-foreground">
					<span className="font-medium text-foreground">Private to you.</span>{' '}
					{context
						? `Sends ${contextRef(context)}'s ${sees}; it ${ai.destination}.`
						: `Sends only what you type; it ${ai.destination}.`}{' '}
					Nothing goes to Buzz unless you press Share.
				</p>
				{ai.rekey && (
					<p
						role="alert"
						className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"
					>
						<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
						This AI’s key can’t be read. Enter it again in Settings → AI.
					</p>
				)}
				{messages.length === 0 && !error && (
					<ul className="flex flex-wrap gap-2" aria-label="Suggested questions">
						{suggestions(context).map((q) => (
							<li key={q}>
								<button
									type="button"
									onClick={() => setText(q)}
									className="rounded-full border px-3 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
								>
									{q}
								</button>
							</li>
						))}
					</ul>
				)}
				<ul className="space-y-3" aria-live="polite">
					{messages.map((m) => (
						<li
							key={m.id}
							className={cn(
								'whitespace-pre-wrap rounded-lg px-3 py-2 text-sm',
								m.role === 'user' ? 'ml-8 bg-muted' : 'border'
							)}
						>
							<span className="sr-only">{m.role === 'user' ? 'You: ' : `${ai.name}: `}</span>
							{textOf(m)}
						</li>
					))}
				</ul>
				{status === 'submitted' && (
					<p role="status" className="animate-pulse text-sm text-muted-foreground">
						{ai.name} is working…
					</p>
				)}
				{error && (
					<div
						role="alert"
						className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs"
					>
						<p className="flex items-center gap-2 font-medium text-destructive">
							<CircleAlert className="size-3.5" aria-hidden />
							Not reachable
						</p>
						<p className="text-muted-foreground">
							{ai.name} didn’t answer. Nothing was sent anywhere else, and your question is still in
							the box. Check it in Settings → AI.
						</p>
					</div>
				)}
				<div ref={end} />
			</div>
			<div className="space-y-2 border-t px-4 py-3">
				{reply && !busy && (
					<div className="flex gap-2">
						<Button variant="outline" size="sm" onClick={copy}>
							<Copy aria-hidden />
							Copy
						</Button>
						<Button variant="outline" size="sm" onClick={share}>
							{copied ? <Check aria-hidden /> : <ExternalLink aria-hidden />}
							{poster.state === 'ready' && shareChannel
								? `Share to #${shareChannel.name}`
								: 'Share to Buzz'}
						</Button>
					</div>
				)}
				<Textarea
					value={text}
					onChange={(e) => setText(e.target.value.slice(0, 4000))}
					onKeyDown={(e) => {
						if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
							e.preventDefault()
							send(text)
						}
					}}
					placeholder={`Ask ${ai.name}…`}
					aria-label="Your question"
					className="max-h-40 min-h-20"
				/>
				{busy ? (
					<Button className="w-full" variant="outline" onClick={() => stop()}>
						<Square aria-hidden />
						Stop
					</Button>
				) : (
					<Button className="w-full" disabled={!text.trim() || ai.rekey} onClick={() => send(text)}>
						Ask {ai.name}
					</Button>
				)}
			</div>
		</>
	)
}

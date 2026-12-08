'use client'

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

// DESIGN.md → Ask an agent (#246). A right-hand sheet that turns a question
// into a message for one agent. Until owner signing lands (#245) the only send
// path is the no-session one: copy the message, open Buzz. The thread states
// (sending, reply) are drawn from `thread` so real posting only has to set it.

type Ask = {
	/** Owner only. Viewers and signed-out visitors get no entry point. */
	enabled: boolean
	open: (context?: AskContext | null) => void
}

const AskCtx = createContext<Ask>({ enabled: false, open: () => {} })
export const useAsk = () => useContext(AskCtx)

export type AskThread =
	| { phase: 'sending'; channel: string; startedAt: number }
	| { phase: 'reply'; channel: string; from: string; text: string }

export function AskProvider({
	agents,
	channels,
	buzzUrl,
	enabled,
	children,
}: {
	agents: AskAgent[]
	/** Channel names the owner is already in. */
	channels: string[]
	buzzUrl: string | null
	enabled: boolean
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
								channels={channels}
								buzzUrl={buzzUrl}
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
	channels,
	buzzUrl,
	initialContext,
}: {
	agents: AskAgent[]
	channels: string[]
	buzzUrl: string | null
	initialContext: AskContext | null
}) {
	const [context, setContext] = useState<AskContext | null>(initialContext)
	const linked = initialContext?.people ?? []
	const ordered = useMemo(() => orderAgents(agents, linked), [agents, linked])
	const [asked, setAsked] = useState<string | null>(
		() => suggestedAgents(agents, linked)[0]?.name ?? null
	)
	const [text, setText] = useState('')
	const [pickerOpen, setPickerOpen] = useState(false)
	const [channel, setChannel] = useState<string | null>(null)
	const [copied, setCopied] = useState(false)
	// Real posting (#245) sets this; until then it stays empty.
	const [thread] = useState<AskThread | null>(null)
	const [now] = useState(() => Math.floor(Date.now() / 1000))
	const inputRef = useRef<HTMLTextAreaElement>(null)

	const agent = agents.find((a) => a.name === asked) ?? null
	const target = channel ?? defaultChannel(channels, context, agent)
	const canSend = Boolean(agent && text.trim())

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

			<div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
				<AgentPicker
					agents={ordered}
					suggested={suggestedAgents(agents, linked)}
					asked={agent}
					open={pickerOpen}
					onOpen={setPickerOpen}
					onPick={(name) => {
						setAsked(name)
						setPickerOpen(false)
						setChannel(null)
					}}
					now={now}
				/>

				{agent?.presence === 'busy' && (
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
				{agent?.presence === 'offline' && (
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

				{thread ? (
					<Thread thread={thread} agent={asked ?? ''} />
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

				<NoSession buzzUrl={buzzUrl} />
			</div>

			<div className="space-y-2 border-t px-4 py-3">
				<p className="text-xs text-muted-foreground">
					Posts to{' '}
					{target ? (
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
					placeholder={agent ? `Ask ${agent.name}…` : 'Pick an agent, then ask…'}
					aria-label="Your question"
					className="max-h-40 min-h-20"
				/>
				<Button className="w-full" disabled={!canSend} onClick={handOff}>
					{copied ? <Check aria-hidden /> : <Copy aria-hidden />}
					{copied ? 'Copied. Open Buzz again' : 'Copy link and open Buzz'}
					{buzzUrl && <ExternalLink aria-hidden />}
				</Button>
			</div>
		</>
	)
}

function AgentPicker({
	agents,
	suggested,
	asked,
	open,
	onOpen,
	onPick,
	now,
}: {
	agents: AskAgent[]
	suggested: AskAgent[]
	asked: AskAgent | null
	open: boolean
	onOpen: (v: boolean) => void
	onPick: (name: string) => void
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
				{asked ? (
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

function NoSession({ buzzUrl }: { buzzUrl: string | null }) {
	return (
		<div className="space-y-1 rounded-lg border border-dashed px-3 py-3 text-xs">
			<p className="flex items-center gap-2 font-medium">
				<KeyRound className="size-3.5" aria-hidden />
				No Buzz session
			</p>
			<p className="text-muted-foreground">
				Posting from here needs your signer, and your key stays there: the dashboard never holds it.
				Until that is connected, copy the message and send it in Buzz
				{buzzUrl ? '' : ' (set BUZZ_WEB_URL to open Buzz from here)'}.
			</p>
		</div>
	)
}

function Thread({ thread, agent }: { thread: AskThread; agent: string }) {
	const [now, setNow] = useState(() => Date.now())
	useEffect(() => {
		if (thread.phase !== 'sending') return
		const t = setInterval(() => setNow(Date.now()), 1000)
		return () => clearInterval(t)
	}, [thread.phase])
	if (thread.phase === 'sending') {
		const s = Math.max(0, Math.round((now - thread.startedAt) / 1000))
		return (
			<div role="status" className="space-y-1 text-sm">
				<p className="text-xs text-muted-foreground">Posted to #{thread.channel}</p>
				<p className="animate-pulse text-muted-foreground">
					{agent} is typing… <span className="tabular-nums">{s}s</span>
				</p>
				<p className="text-xs text-muted-foreground">
					You can close this. The reply still lands in Buzz.
				</p>
			</div>
		)
	}
	return (
		<div className="space-y-1 rounded-lg border px-3 py-2 text-sm">
			<p className="text-xs font-medium">{thread.from}</p>
			<p className="whitespace-pre-wrap">{thread.text}</p>
		</div>
	)
}

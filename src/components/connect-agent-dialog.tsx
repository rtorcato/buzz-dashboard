'use client'

import { cn } from 'cn'
import {
	ArrowLeft,
	ArrowRight,
	Check,
	ChevronRight,
	CircleCheckBig,
	Eye,
	Info,
	LoaderCircle,
	Search,
	Shield,
	UserPlus,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CopyButton } from '@/components/copy-button'
import { HostsField } from '@/components/ingest-hosts-field'
import { PlatformLogo, SourceBadge } from '@/components/source-badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatAge } from '@/lib/age'
import { slugAgentId, snippetsFor, testPost } from '@/lib/connect-snippets'
import { AGENT_ID_RE } from '@/lib/event-ingest'
import { call } from '@/lib/ingest-client'
import type { PlatformAgent } from '@/lib/ingest-tokens'
import {
	BUZZ_PLATFORM,
	CATEGORY_CHIPS,
	CUSTOM_PLATFORM_LABEL,
	customPlatformError,
	type PickerRow,
	PLATFORM_COUNT,
	pickerGroups,
	platformByKey,
	platformName,
} from '@/lib/platforms'

// DESIGN.md → Settings → Sources → Connect an agent (#208), to the v3 boards
// signed off on 2026-12-01 in #201: Platform → Token → Connect → Waiting →
// First event. One token per platform: the second agent on a platform skips
// the Token step. The agent's name and ID live in the snippet; nothing is
// stored beyond the token and the events themselves.

type Stage = 'pick' | 'token' | 'connect' | 'waiting' | 'done'
const STEPS = ['Platform', 'Token', 'Connect', 'First event'] as const
const STEP_OF: Record<Stage, number> = { pick: 0, token: 1, connect: 2, waiting: 3, done: 3 }

type FirstEvent = Pick<PlatformAgent, 'agent' | 'agentId' | 'kind' | 'title' | 'lastEventAt'>

export type ConnectPlatform = { platform: string; agents: number }

export function ConnectAgentDialog({
	open,
	onOpenChange,
	endpoint,
	defaultHosts,
	tokens,
	startPlatform,
}: {
	open: boolean
	onOpenChange: (open: boolean) => void
	endpoint: string
	/** github.com and the relay host, for a new platform. */
	defaultHosts: string[]
	/** Platforms that already have a token. */
	tokens: ConnectPlatform[]
	/** Skip the picker: add an agent to this platform (the row's "Add agent"). */
	startPlatform: string | null
}) {
	// The body is keyed on each open, so every run starts clean.
	const [run, setRun] = useState(0)
	useEffect(() => {
		if (open) setRun((n) => n + 1)
	}, [open])
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-y-0 max-md:rounded-b-none"
				showCloseButton
			>
				{open && (
					<Wizard
						key={run}
						endpoint={endpoint}
						defaultHosts={defaultHosts}
						tokens={tokens}
						startPlatform={startPlatform}
						onClose={() => onOpenChange(false)}
					/>
				)}
			</DialogContent>
		</Dialog>
	)
}

function Wizard({
	endpoint,
	defaultHosts,
	tokens,
	startPlatform,
	onClose,
}: {
	endpoint: string
	defaultHosts: string[]
	tokens: ConnectPlatform[]
	startPlatform: string | null
	onClose: () => void
}) {
	const router = useRouter()
	const hasToken = (platform: string) => has(tokens, platform)

	const [stage, setStage] = useState<Stage>(startPlatform ? 'connect' : 'pick')
	const [platform, setPlatform] = useState<string | null>(startPlatform)
	// The full token, only in the run that created it.
	const [token, setToken] = useState<string | null>(null)
	const [hosts, setHosts] = useState(defaultHosts)
	const [saved, setSaved] = useState(false)
	const [name, setName] = useState('')
	const [agentId, setAgentId] = useState('')
	const [idEdited, setIdEdited] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [first, setFirst] = useState<FirstEvent | null>(null)
	// agentId → newest event time when the Connect step opened.
	const baseline = useRef<Map<string, string> | null>(null)

	const loadBaseline = useCallback(async (p: string) => {
		const r = await call(`/api/sources/platforms/${p}/agents`, 'GET')
		baseline.current = new Map(
			r.ok
				? (r.data as { agents: PlatformAgent[] }).agents.map((a) => [a.agentId, a.lastEventAt])
				: []
		)
	}, [])
	useEffect(() => {
		if (startPlatform) void loadBaseline(startPlatform)
	}, [startPlatform, loadBaseline])

	const toConnect = async (p: string) => {
		await loadBaseline(p)
		setStage('connect')
	}

	// Continue from the picker: create the token, or skip it when there is one.
	const fromPick = async (p: string) => {
		setPlatform(p)
		setError(null)
		if (hasToken(p)) return toConnect(p)
		setBusy(true)
		const r = await call('/api/sources/platforms', 'POST', { platform: p, linkHosts: defaultHosts })
		setBusy(false)
		if (!r.ok) return setError(r.error)
		setToken((r.data as { token: string }).token)
		router.refresh()
		setStage('token')
	}

	// Continue from the Token step: save any host change, then on to Connect.
	const fromToken = async () => {
		if (!platform) return
		setError(null)
		const changed =
			hosts.length !== defaultHosts.length || hosts.some((h, i) => h !== defaultHosts[i])
		if (changed) {
			setBusy(true)
			const r = await call(`/api/sources/platforms/${platform}`, 'PATCH', { linkHosts: hosts })
			setBusy(false)
			if (!r.ok) return setError(r.error)
			router.refresh()
		}
		await toConnect(platform)
	}

	const idProblem =
		agentId && !AGENT_ID_RE.test(agentId)
			? 'Printable characters only, no spaces, up to 128.'
			: !agentId
				? 'Enter an agent ID.'
				: null
	const nameProblem = !name.trim()
		? 'Enter a name.'
		: [...name].length > 64
			? 'Up to 64 characters.'
			: null
	const ready = !idProblem && !nameProblem

	// Waiting: poll for the agent's first event. Sets `first` when it arrives.
	const [waited, setWaited] = useState(0)
	useEffect(() => {
		if (stage !== 'waiting' || !platform) return
		let stopped = false
		const t0 = Date.now()
		const tick = setInterval(() => setWaited(Math.floor((Date.now() - t0) / 1000)), 1000)
		const poll = async () => {
			const r = await call(
				`/api/sources/platforms/${platform}/agents?agentId=${encodeURIComponent(agentId)}`,
				'GET'
			)
			if (stopped || !r.ok) return
			const hit = (r.data as { agents: PlatformAgent[] }).agents[0]
			if (hit && hit.lastEventAt !== baseline.current?.get(hit.agentId)) {
				setFirst(hit)
				setStage('done')
				router.refresh()
			}
		}
		void poll()
		const id = setInterval(poll, 3000)
		return () => {
			stopped = true
			clearInterval(id)
			clearInterval(tick)
		}
	}, [stage, platform, agentId, router])

	const step = STEP_OF[stage]
	const titles: Record<Stage, [string, string]> = {
		pick: ['Connect an agent', 'Pick where the agent runs. Each platform gets its own token.'],
		token: [
			'Connect an agent',
			'Send events from an agent on any platform. Takes about two minutes.',
		],
		connect:
			platform && hasToken(platform) && !token
				? [
						`Add an agent to ${platformName(platform)}`,
						'This platform already has a token, so there’s no token step. Name the agent and copy the snippet.',
					]
				: ['Connect an agent', 'Name the agent, then copy the snippet to where it runs.'],
		waiting: ['Connect an agent', 'Waiting for the agent to send its first event.'],
		done: ['Connect an agent', 'The agent is reporting.'],
	}

	return (
		<>
			<div className="space-y-3 border-b px-4 pt-4 pr-12 pb-4 sm:px-6">
				<div>
					<DialogTitle className="text-base font-semibold">{titles[stage][0]}</DialogTitle>
					<DialogDescription className="mt-1">{titles[stage][1]}</DialogDescription>
				</div>
				<Stepper step={step} />
			</div>

			{stage === 'pick' && (
				<PickStep
					tokens={tokens}
					busy={busy}
					error={error}
					onCancel={onClose}
					onContinue={fromPick}
				/>
			)}
			{stage === 'token' && platform && token && (
				<TokenStep
					platform={platform}
					token={token}
					hosts={hosts}
					onHosts={setHosts}
					saved={saved}
					onSaved={setSaved}
					busy={busy}
					error={error}
					onBack={() => {
						setStage('pick')
						setError(null)
					}}
					onContinue={fromToken}
				/>
			)}
			{stage === 'connect' && platform && (
				<ConnectStep
					platform={platform}
					endpoint={endpoint}
					token={token}
					name={name}
					agentId={agentId}
					nameProblem={nameProblem}
					idProblem={idProblem}
					ready={ready}
					onName={(v) => {
						setName(v)
						if (!idEdited) setAgentId(slugAgentId(v))
					}}
					onAgentId={(v) => {
						setIdEdited(true)
						setAgentId(v.trim())
					}}
					onBack={() => setStage(token ? 'token' : startPlatform ? 'connect' : 'pick')}
					canGoBack={!startPlatform || Boolean(token)}
					onNext={() => setStage('waiting')}
				/>
			)}
			{stage === 'waiting' && platform && (
				<WaitingStep
					platform={platform}
					endpoint={endpoint}
					token={token}
					name={name}
					agentId={agentId}
					waited={waited}
					onBack={() => setStage('connect')}
					onLater={onClose}
				/>
			)}
			{stage === 'done' && platform && first && (
				<DoneStep
					platform={platform}
					first={first}
					onAnother={() => {
						setName('')
						setAgentId('')
						setIdEdited(false)
						setFirst(null)
						void toConnect(platform)
					}}
					onClose={onClose}
				/>
			)}
		</>
	)
}

/** Four steps on a laptop, "Step N of 4" with bars on a phone. */
function Stepper({ step }: { step: number }) {
	return (
		<>
			<ol className="hidden items-center gap-2 text-xs md:flex" aria-label="Progress">
				{STEPS.map((s, i) => (
					<li
						key={s}
						aria-current={i === step ? 'step' : undefined}
						className={cn(
							'flex items-center gap-2',
							i === step ? 'text-foreground' : 'text-muted-foreground'
						)}
					>
						{i > 0 && <span className="h-px w-6 bg-border" aria-hidden />}
						<span
							className={cn(
								'flex size-5 items-center justify-center rounded-full border text-[11px] font-medium',
								i < step && 'border-success/40 bg-success/10 text-success',
								i === step && 'border-primary bg-primary text-primary-foreground'
							)}
						>
							{i < step ? <Check className="size-3" aria-hidden /> : i + 1}
						</span>
						<span className={cn(i === step && 'font-medium')}>{s}</span>
					</li>
				))}
			</ol>
			<div className="space-y-2 md:hidden">
				<p className="flex items-center justify-between text-sm">
					<b className="font-medium">
						Step {step + 1} of {STEPS.length} · {STEPS[step]}
					</b>
					<span className="text-xs text-muted-foreground">
						{STEPS[step + 1] ? `Next: ${STEPS[step + 1]}` : ''}
					</span>
				</p>
				<div className="flex gap-1" aria-hidden>
					{STEPS.map((s, i) => (
						<span
							key={s}
							className={cn('h-1 flex-1 rounded-full', i <= step ? 'bg-foreground' : 'bg-border')}
						/>
					))}
				</div>
			</div>
		</>
	)
}

function Body({ children }: { children: React.ReactNode }) {
	return (
		<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">{children}</div>
	)
}

/** Cancel/back on the left, the main action on the right; stacked on a phone. */
function Footer({ children }: { children: React.ReactNode }) {
	return (
		<div className="flex flex-col-reverse gap-2 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-end sm:px-6 [&>:first-child]:sm:mr-auto">
			{children}
		</div>
	)
}

const btn = 'h-9 max-md:h-11'

function Tier({ tier }: { tier: 'guided' | 'webhook' }) {
	return (
		<span
			className={cn(
				'shrink-0 rounded-md border px-1 py-px text-[10px] font-medium sm:px-1.5 sm:py-0.5 sm:text-[11px]',
				tier === 'guided'
					? 'border-primary/30 bg-primary/10 text-foreground'
					: 'bg-muted text-muted-foreground'
			)}
		>
			{tier === 'guided' ? 'Guided' : 'Webhook'}
		</span>
	)
}

/* ------------------------------------------------------------------ pick */

function PickStep({
	tokens,
	busy,
	error,
	onCancel,
	onContinue,
}: {
	tokens: ConnectPlatform[]
	busy: boolean
	error: string | null
	onCancel: () => void
	onContinue: (platform: string) => void
}) {
	const [query, setQuery] = useState('')
	const [chip, setChip] = useState(0)
	const [sel, setSel] = useState<string | null>(null)
	const [custom, setCustom] = useState('')
	const [touched, setTouched] = useState(false)
	const customRef = useRef<HTMLInputElement>(null)

	const groups = useMemo(
		() =>
			pickerGroups({
				query,
				category: CATEGORY_CHIPS[chip]?.group ?? null,
				tokens,
				buzzConnected: true,
			}),
		[query, chip, tokens]
	)
	const shown = groups.reduce((n, g) => n + g.rows.length, 0)
	const takenKeys = tokens.map((t) => t.platform)
	// "Something else" is last, under "Not listed", whenever All is showing.
	const showCustom =
		chip === 0 &&
		(!query.trim() || CUSTOM_PLATFORM_LABEL.toLowerCase().includes(query.trim().toLowerCase()))
	const customProblem = sel === 'custom' ? customPlatformError(custom, takenKeys) : null
	const picked = sel && sel !== 'custom' ? platformByKey(sel) : null
	const target = sel === 'custom' ? custom.trim() : sel
	const targetName = sel === 'custom' ? custom.trim() || CUSTOM_PLATFORM_LABEL : picked?.name

	const choose = (key: string) => {
		setSel(key)
		setTouched(false)
		if (key === 'custom') setTimeout(() => customRef.current?.focus(), 0)
	}
	const canContinue = Boolean(sel) && !customProblem && !busy

	return (
		<>
			<Body>
				<div className="space-y-2.5">
					<div className="relative">
						<Search
							className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
							aria-hidden
						/>
						<Input
							aria-label="Search platforms"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={`Search ${PLATFORM_COUNT} platforms`}
							autoComplete="off"
							spellCheck={false}
							className="pr-24 pl-9 max-md:h-11"
						/>
						{query && (
							<span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">
								{shown + (showCustom ? 1 : 0)} of {PLATFORM_COUNT}
							</span>
						)}
					</div>
					<fieldset className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 pb-0.5">
						<legend className="sr-only">Category</legend>
						{CATEGORY_CHIPS.map((c, i) => (
							<button
								key={c.label}
								type="button"
								aria-pressed={chip === i}
								onClick={() => setChip(i)}
								className={cn(
									'shrink-0 rounded-md border px-2.5 py-1 text-xs max-md:h-9',
									chip === i
										? 'border-foreground/60 bg-foreground text-background'
										: 'text-muted-foreground hover:text-foreground'
								)}
							>
								{c.label}
							</button>
						))}
					</fieldset>
				</div>

				<fieldset className="max-h-[min(22rem,48dvh)] min-w-0 overflow-y-auto rounded-lg border max-md:max-h-[44dvh]">
					<legend className="sr-only">Platform</legend>
					{groups.map((g) => (
						<div key={g.label}>
							<p className="sticky top-0 z-10 border-b bg-popover px-3 py-1.5 text-xs font-medium text-muted-foreground">
								{g.label} <span className="text-faint">· {g.rows.length}</span>
							</p>
							<div className="p-1">
								{g.rows.map((r) => (
									<PickRow key={r.key} r={r} sel={sel} query={query} onChoose={choose} />
								))}
							</div>
						</div>
					))}
					{showCustom && (
						<div>
							<p className="sticky top-0 z-10 border-b bg-popover px-3 py-1.5 text-xs font-medium text-muted-foreground">
								Not listed
							</p>
							<div className="p-1">
								<button
									type="button"
									aria-pressed={sel === 'custom'}
									onClick={() => choose('custom')}
									className={cn(
										'flex w-full items-center gap-3 rounded-lg border border-transparent px-2.5 py-2 text-left max-md:min-h-12',
										sel === 'custom' ? 'border-primary/50 bg-primary/10' : 'hover:bg-muted'
									)}
								>
									<span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
										<PlatformLogo platform="custom" className="size-[18px]" />
									</span>
									<span className="min-w-0 flex-1">
										<span className="block truncate text-sm font-medium">
											{CUSTOM_PLATFORM_LABEL}
										</span>
										<span className="block text-xs text-muted-foreground">
											Name the platform, then POST JSON from anywhere.
										</span>
									</span>
									<Tier tier="webhook" />
									<span
										aria-hidden
										className={cn(
											'flex size-4 shrink-0 items-center justify-center rounded-full border',
											sel === 'custom' && 'border-primary bg-primary'
										)}
									>
										{sel === 'custom' && (
											<span className="size-1.5 rounded-full bg-primary-foreground" />
										)}
									</span>
								</button>
							</div>
						</div>
					)}
					{shown === 0 && !showCustom && (
						<p className="px-4 py-8 text-center text-sm text-muted-foreground">
							Nothing matches “{query}”. Clear the search, or pick Something else to name it.
						</p>
					)}
				</fieldset>

				<p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
					<span className="flex items-center gap-1.5">
						<Tier tier="guided" />
						Ready-made snippet for that platform
					</span>
					<span className="flex items-center gap-1.5">
						<Tier tier="webhook" />
						POST JSON, with the platform preset
					</span>
				</p>

				{sel === 'custom' ? (
					<div className="space-y-1.5 rounded-lg border border-dashed p-3">
						<label htmlFor="custom-platform" className="text-sm font-medium">
							Platform name
						</label>
						<Input
							id="custom-platform"
							ref={customRef}
							value={custom}
							maxLength={32}
							autoComplete="off"
							spellCheck={false}
							placeholder="nightly-cron"
							aria-invalid={touched && customProblem !== null}
							className="font-mono max-md:h-11"
							onChange={(e) => setCustom(e.target.value)}
							onBlur={() => setTouched(true)}
							onKeyDown={(e) => {
								if (e.key === 'Enter' && canContinue && target) onContinue(target)
							}}
						/>
						<p className="text-xs text-muted-foreground">
							Lowercase, like <code className="font-mono">nightly-cron</code>. It becomes the source
							badge and filter.
						</p>
						{touched && customProblem && (
							<p role="alert" className="text-xs text-destructive">
								{customProblem}
							</p>
						)}
					</div>
				) : (
					picked && (
						<p className="flex items-start gap-2 text-xs text-muted-foreground">
							<Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
							{has(tokens, picked.key)
								? 'This platform already has a token, so the next step is naming the agent.'
								: `New platform, new token. Next you get ${picked.tier === 'guided' ? 'a guided snippet' : 'the webhook snippet'}: ${picked.method.toLowerCase()}.`}
						</p>
					)
				)}
				{error && (
					<p role="alert" className="text-xs text-destructive">
						{error}
					</p>
				)}
			</Body>
			<Footer>
				<Button variant="ghost" className={btn} onClick={onCancel}>
					Cancel
				</Button>
				<Button
					className={btn}
					disabled={!canContinue}
					onClick={() => {
						setTouched(true)
						if (canContinue && target) onContinue(target)
					}}
				>
					{sel ? `Continue with ${targetName}` : 'Pick a platform'}
					<ChevronRight aria-hidden />
				</Button>
			</Footer>
		</>
	)
}

/** One platform row on the picker. */
function PickRow({
	r,
	sel,
	query,
	onChoose,
}: {
	r: PickerRow
	sel: string | null
	query: string
	onChoose: (key: string) => void
}) {
	const on = sel === r.key
	const isBuzz = r.key === BUZZ_PLATFORM.key
	return (
		<button
			type="button"
			aria-pressed={on}
			disabled={isBuzz}
			onClick={() => onChoose(r.key)}
			className={cn(
				'flex w-full items-center gap-3 rounded-lg border border-transparent px-2.5 py-2 text-left max-md:min-h-12',
				on ? 'border-primary/50 bg-primary/10' : 'hover:bg-muted',
				isBuzz && 'cursor-default opacity-70 hover:bg-transparent'
			)}
		>
			<span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
				<PlatformLogo platform={r.key} className="size-[18px]" />
			</span>
			<span className="min-w-0 flex-1">
				<span className="block truncate text-sm font-medium">{highlight(r.name, query)}</span>
				<span className="block text-xs text-muted-foreground max-sm:line-clamp-2 sm:truncate">
					{r.method}
				</span>
			</span>
			{isBuzz ? (
				<span className="inline-flex items-center gap-1 rounded-md border border-success/20 bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success">
					<CircleCheckBig className="size-3" aria-hidden />
					Connected
				</span>
			) : r.token ? (
				<span className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-muted px-1.5 py-0.5 text-xs">
					Has a token{r.agents ? ` · ${r.agents} agent${r.agents === 1 ? '' : 's'}` : ''}
				</span>
			) : (
				<Tier tier={r.tier} />
			)}
			{!isBuzz && (
				<span
					aria-hidden
					className={cn(
						'flex size-4 shrink-0 items-center justify-center rounded-full border',
						on && 'border-primary bg-primary'
					)}
				>
					{on && <span className="size-1.5 rounded-full bg-primary-foreground" />}
				</span>
			)}
		</button>
	)
}

const has = (tokens: ConnectPlatform[], platform: string) =>
	tokens.some((t) => t.platform === platform)

/** The search match, marked. */
function highlight(text: string, q: string) {
	const n = q.trim()
	if (!n) return text
	const i = text.toLowerCase().indexOf(n.toLowerCase())
	if (i < 0) return text
	return (
		<>
			{text.slice(0, i)}
			<mark className="rounded-sm bg-primary/25 text-foreground">
				{text.slice(i, i + n.length)}
			</mark>
			{text.slice(i + n.length)}
		</>
	)
}

/* ----------------------------------------------------------------- token */

function TokenStep({
	platform,
	token,
	hosts,
	onHosts,
	saved,
	onSaved,
	busy,
	error,
	onBack,
	onContinue,
}: {
	platform: string
	token: string
	hosts: string[]
	onHosts: (h: string[]) => void
	saved: boolean
	onSaved: (v: boolean) => void
	busy: boolean
	error: string | null
	onBack: () => void
	onContinue: () => void
}) {
	return (
		<>
			<Body>
				<p className="flex flex-wrap items-center gap-2 text-sm">
					<SourceBadge platform={platform} />
					<span className="font-mono font-medium">{platform}</span>
					<span className="text-muted-foreground">· new platform, new token</span>
				</p>
				<div className="space-y-3 rounded-lg border border-warning/30 bg-warning/5 p-3">
					<p className="flex items-center gap-2 text-sm font-medium text-warning">
						<Eye className="size-4" aria-hidden />
						Copy it now. It won’t be shown again.
					</p>
					<div className="flex items-center gap-2">
						<code className="min-w-0 flex-1 truncate rounded-md border bg-muted px-3 py-2 font-mono text-[13px]">
							{token}
						</code>
						<CopyButton value={token} label="Copy token" />
					</div>
					<p className="text-xs text-muted-foreground">
						Every {platform} agent uses this one token. The dashboard keeps only a hash. Lost it?
						Rotate it, then update every {platform} agent.
					</p>
				</div>
				<HostsField
					hosts={hosts}
					onChange={onHosts}
					label="Link hosts"
					hint="An event’s link must point to one of these hosts. Add your tracker or CI host if events link there."
				/>
				<label className="flex min-h-9 items-center gap-2.5 text-sm max-md:min-h-11">
					<input
						type="checkbox"
						checked={saved}
						onChange={(e) => onSaved(e.target.checked)}
						className="size-4 accent-[var(--primary)]"
					/>
					I’ve saved this token somewhere safe
				</label>
				<p className="flex items-start gap-2 text-xs text-muted-foreground">
					<Shield className="mt-0.5 size-3.5 shrink-0" aria-hidden />
					<span>
						This token can only post events as <code className="font-mono">{platform}</code>. It
						can’t read the dashboard, Buzz or GitHub.
					</span>
				</p>
				{error && (
					<p role="alert" className="text-xs text-destructive">
						{error}
					</p>
				)}
			</Body>
			<Footer>
				<Button variant="ghost" className={btn} onClick={onBack}>
					<ArrowLeft aria-hidden />
					Back
				</Button>
				<Button className={btn} disabled={!saved || busy} onClick={onContinue}>
					Continue
					<ChevronRight aria-hidden />
				</Button>
			</Footer>
		</>
	)
}

/* --------------------------------------------------------------- connect */

function ConnectStep({
	platform,
	endpoint,
	token,
	name,
	agentId,
	nameProblem,
	idProblem,
	ready,
	onName,
	onAgentId,
	onBack,
	canGoBack,
	onNext,
}: {
	platform: string
	endpoint: string
	token: string | null
	name: string
	agentId: string
	nameProblem: string | null
	idProblem: string | null
	ready: boolean
	onName: (v: string) => void
	onAgentId: (v: string) => void
	onBack: () => void
	canGoBack: boolean
	onNext: () => void
}) {
	const [touched, setTouched] = useState(false)
	const [tab, setTab] = useState(0)
	const snippets = useMemo(
		() =>
			snippetsFor({
				platform,
				endpoint,
				agent: name.trim() || 'my-agent',
				agentId: agentId || 'my-agent',
				token,
			}),
		[platform, endpoint, name, agentId, token]
	)
	const current = snippets[Math.min(tab, snippets.length - 1)]
	const second = !token

	return (
		<>
			<Body>
				{second && (
					<p className="flex items-start gap-2.5 rounded-lg border border-success/20 bg-success/5 p-3 text-sm">
						<Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
						<span>
							<span className="block font-medium">
								Uses the <code className="font-mono">{platform}</code> token
							</span>
							<span className="text-xs text-muted-foreground">
								One token per platform. Where it’s already set, the snippet works as is. On a new
								machine, paste the token from where you saved it.
							</span>
						</span>
					</p>
				)}
				<div className="grid gap-3 sm:grid-cols-2">
					<div className="space-y-1.5">
						<label htmlFor="agent-name" className="text-sm font-medium">
							Agent name
						</label>
						<Input
							id="agent-name"
							value={name}
							autoComplete="off"
							maxLength={64}
							placeholder="Sable"
							aria-invalid={touched && nameProblem !== null}
							className="max-md:h-11"
							onChange={(e) => onName(e.target.value)}
							onBlur={() => setTouched(true)}
						/>
						<p className="text-xs text-muted-foreground">
							Shown on the dashboard. Sent as <code className="font-mono">agent</code>.
						</p>
						{touched && nameProblem && (
							<p role="alert" className="text-xs text-destructive">
								{nameProblem}
							</p>
						)}
					</div>
					<div className="space-y-1.5">
						<label htmlFor="agent-id" className="text-sm font-medium">
							Agent ID
						</label>
						<Input
							id="agent-id"
							value={agentId}
							autoComplete="off"
							spellCheck={false}
							maxLength={128}
							placeholder="sable"
							aria-invalid={touched && idProblem !== null}
							className="font-mono max-md:h-11"
							onChange={(e) => onAgentId(e.target.value)}
							onBlur={() => setTouched(true)}
						/>
						<p className="text-xs text-muted-foreground">
							Sent as <code className="font-mono">agentId</code>. Keep it stable: it’s how the
							dashboard tells agents apart.
						</p>
						{touched && idProblem && (
							<p role="alert" className="text-xs text-destructive">
								{idProblem}
							</p>
						)}
					</div>
				</div>

				<div className="space-y-2">
					<div className="flex gap-1 overflow-x-auto border-b">
						{snippets.map((s, i) => (
							<button
								key={s.id}
								type="button"
								aria-pressed={tab === i}
								onClick={() => setTab(i)}
								className={cn(
									'-mb-px shrink-0 border-b-2 px-3 py-2 text-sm max-md:min-h-11',
									tab === i
										? 'border-primary font-medium text-foreground'
										: 'border-transparent text-muted-foreground hover:text-foreground'
								)}
							>
								{s.label}
							</button>
						))}
					</div>
					{current && (
						<div className="space-y-2">
							{current.note && <p className="text-xs text-muted-foreground">{current.note}</p>}
							<div className="relative">
								<pre className="max-h-64 overflow-auto rounded-md border bg-muted p-3 pr-14 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
									{current.code}
								</pre>
								<div className="absolute top-2 right-2">
									<CopyButton value={current.code} label="Copy snippet" />
								</div>
							</div>
						</div>
					)}
				</div>
				<p className="flex items-start gap-2 text-xs text-muted-foreground">
					<Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
					<span>
						{second
							? 'Only the name and ID differ between agents. Restart the agent after saving.'
							: 'The token is filled in for this view only. Restart the agent after saving.'}
					</span>
				</p>
			</Body>
			<Footer>
				{canGoBack ? (
					<Button variant="ghost" className={btn} onClick={onBack}>
						<ArrowLeft aria-hidden />
						Back
					</Button>
				) : (
					<span />
				)}
				<Button
					className={btn}
					onClick={() => {
						setTouched(true)
						if (ready) onNext()
					}}
				>
					I’ve added it
					<ChevronRight aria-hidden />
				</Button>
			</Footer>
		</>
	)
}

/* --------------------------------------------------------------- waiting */

const clock = (s: number) =>
	s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`

function WaitingStep({
	platform,
	endpoint,
	token,
	name,
	agentId,
	waited,
	onBack,
	onLater,
}: {
	platform: string
	endpoint: string
	token: string | null
	name: string
	agentId: string
	waited: number
	onBack: () => void
	onLater: () => void
}) {
	const host = useMemo(() => {
		try {
			return new URL(endpoint).host
		} catch {
			return endpoint
		}
	}, [endpoint])
	const test = testPost({ platform, endpoint, agent: name.trim(), agentId, token })
	return (
		<>
			<Body>
				<div className="flex flex-col items-center gap-2.5 py-4 text-center" aria-live="polite">
					<LoaderCircle
						className="size-7 animate-spin text-muted-foreground motion-reduce:animate-none"
						aria-hidden
					/>
					<p className="text-base font-medium">Waiting for {name.trim()}’s first event…</p>
					<p className="max-w-md text-sm text-muted-foreground">
						Run the agent once on that machine. This updates by itself when an event with{' '}
						<code className="font-mono">agentId</code> <code className="font-mono">{agentId}</code>{' '}
						arrives.
					</p>
					<p className="font-mono text-xs text-faint">
						listening for {clock(waited)} · platform {platform}
					</p>
				</div>
				<div className="space-y-2 rounded-lg border border-dashed p-3">
					<p className="text-sm font-medium">Want to test without running the agent?</p>
					<div className="relative">
						<pre className="overflow-auto rounded-md border bg-muted p-3 pr-14 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
							{test}
						</pre>
						<div className="absolute top-2 right-2">
							<CopyButton value={test} label="Copy test command" />
						</div>
					</div>
				</div>
				<details className="text-sm" open={waited >= 120}>
					<summary className="cursor-pointer font-medium max-md:min-h-11">
						Nothing after a few minutes?
					</summary>
					<ul className="mt-2 ml-5 list-disc space-y-1 text-sm text-muted-foreground">
						<li>
							The machine must reach <code className="font-mono text-xs">{host}</code>.
						</li>
						<li>
							<code className="font-mono text-xs">401</code>: the token is wrong, rotated or
							revoked. <code className="font-mono text-xs">400</code>: the body lists what’s
							invalid, often a <code className="font-mono text-xs">link</code> host that isn’t
							allowed.
						</li>
						<li>Most agents read their settings at start, so restart it.</li>
					</ul>
				</details>
			</Body>
			<Footer>
				<Button variant="ghost" className={btn} onClick={onBack}>
					<ArrowLeft aria-hidden />
					Back to snippet
				</Button>
				<Button variant="outline" className={btn} onClick={onLater}>
					Finish later
				</Button>
				<Button className={btn} disabled aria-disabled="true">
					Done
				</Button>
			</Footer>
		</>
	)
}

/* ------------------------------------------------------------------ done */

function DoneStep({
	platform,
	first,
	onAnother,
	onClose,
}: {
	platform: string
	first: FirstEvent
	onAnother: () => void
	onClose: () => void
}) {
	const router = useRouter()
	const age = formatAge(Math.max(0, Date.now() - new Date(first.lastEventAt).getTime()))
	return (
		<>
			<Body>
				<div className="space-y-3 rounded-lg border border-success/25 bg-success/5 p-4">
					<div className="flex items-center gap-3">
						<span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium uppercase">
							{first.agent.slice(0, 2)}
						</span>
						<div className="min-w-0 flex-1 space-y-1">
							<p className="flex flex-wrap items-center gap-2">
								<b className="font-semibold">{first.agent}</b>
								<SourceBadge platform={platform} />
								<span className="inline-flex items-center gap-1 rounded-md border border-success/20 bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success">
									<CircleCheckBig className="size-3" aria-hidden />
									First event received
								</span>
							</p>
							<p className="truncate text-xs text-muted-foreground">
								{first.kind} · “{first.title}” · {age} ago ·{' '}
								<span className="font-mono">
									{platform}:{first.agentId}
								</span>
							</p>
						</div>
					</div>
				</div>
			</Body>
			<Footer>
				<Button variant="ghost" className={btn} onClick={onAnother}>
					<UserPlus aria-hidden />
					Add another agent
				</Button>
				<Button
					className={btn}
					render={<Link href="/timeline" />}
					onClick={() => {
						onClose()
						router.refresh()
					}}
				>
					Open Timeline
					<ArrowRight aria-hidden />
				</Button>
			</Footer>
		</>
	)
}

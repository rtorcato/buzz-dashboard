'use client'

import { useCopy } from '@rtorcato/react-common'
import {
	Box,
	Check,
	ChevronDown,
	CircleX,
	Copy,
	Download,
	Lock,
	SquareTerminal,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { searchWithoutToken, tokenFromSearch } from '@/lib/setup-link'

const TAB_KEY = 'setup-gate-tab'
type Tab = 'docker' | 'term'
const SEARCH_TERM = 'setup token'
const CMD = 'docker logs buzz-dashboard-dashboard-1 2>&1 | grep "setup token"'

const pill = 'rounded bg-muted px-1.5 py-0.5 font-medium text-foreground'

function CopyTermButton() {
	const { copy, copied } = useCopy(1500)
	return (
		<Button
			type="button"
			variant="outline"
			size="sm"
			aria-label={copied ? 'Copied' : `Copy search term ${SEARCH_TERM}`}
			onClick={() => copy(SEARCH_TERM)}
		>
			{copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy'}
		</Button>
	)
}

function Marker({ n, className = '' }: { n: number; className?: string }) {
	return (
		<span
			className={`absolute flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground ${className}`}
		>
			{n}
		</span>
	)
}

// A drawn outline of the Docker Desktop window, not a screenshot: no Docker
// artwork. Decorative; the steps carry the meaning. Hidden below 360px.
function DockerIllustration() {
	return (
		<div
			aria-hidden="true"
			className="relative overflow-hidden rounded-lg border bg-background text-[10px] text-muted-foreground max-[360px]:hidden"
		>
			<div className="flex h-5 items-center gap-1 border-b bg-muted px-2">
				<span className="size-1.5 rounded-full bg-border" />
				<span className="size-1.5 rounded-full bg-border" />
				<span className="size-1.5 rounded-full bg-border" />
			</div>
			<div className="flex">
				<div className="relative w-20 shrink-0 space-y-1 border-r p-2">
					<div className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
						Containers
					</div>
					<div className="px-1.5">Images</div>
					<div className="px-1.5">Volumes</div>
					<Marker n={1} className="-right-2 top-2" />
				</div>
				<div className="min-w-0 flex-1 space-y-1.5 p-2">
					<div className="relative truncate pr-5 font-medium text-foreground">
						buzz-dashboard › dashboard
						<Marker n={2} className="-top-0.5 right-0" />
					</div>
					<div className="relative flex gap-3 border-b pb-1 pr-5">
						<span>Inspect</span>
						<span className="font-medium text-foreground">Logs</span>
						<span>Files</span>
						<Marker n={3} className="-top-0.5 right-0" />
					</div>
					<div className="relative rounded border px-1.5 py-0.5 pr-5 font-mono">
						{SEARCH_TERM}
						<Marker n={4} className="right-0.5 top-0.5" />
					</div>
					<div className="space-y-0.5 font-mono">
						<div className="truncate">ready in 412ms</div>
						<div className="truncate rounded bg-primary/15 px-1 text-foreground">
							setup token: 7Q2M-…-PB3W
						</div>
						<div className="truncate">listening on :3000</div>
					</div>
				</div>
			</div>
		</div>
	)
}

function WhereToFind({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
	const steps = [
		<>
			Open Docker Desktop and choose <span className={pill}>Containers</span> on the left.
		</>,
		<>
			Open <span className={pill}>buzz-dashboard</span>, then click{' '}
			<span className={pill}>dashboard</span>.
		</>,
		<>
			Go to the <span className={pill}>Logs</span> tab.
		</>,
		<span key="search" className="inline-flex flex-wrap items-center gap-2">
			Search the logs for
			<code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{SEARCH_TERM}</code>
			<CopyTermButton />
		</span>,
	]
	return (
		<Tabs value={tab} onValueChange={(v) => onTab(v as Tab)} className="gap-3">
			<p className="text-sm font-medium">Where to find the token</p>
			<TabsList className="h-9 w-full">
				<TabsTrigger value="docker">
					<Box aria-hidden /> Docker Desktop
				</TabsTrigger>
				<TabsTrigger value="term">
					<SquareTerminal aria-hidden /> Terminal
				</TabsTrigger>
			</TabsList>
			<TabsContent value="docker" className="space-y-3">
				<ol className="space-y-2">
					{steps.map((step, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed list of four steps.
						<li key={i} className="flex items-start gap-2.5">
							<span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
								{i + 1}
							</span>
							<span className="pt-px">{step}</span>
						</li>
					))}
				</ol>
				<p className="text-xs text-muted-foreground">
					Copy the code after <code className="font-mono">setup token:</code> and paste it below.
				</p>
				<DockerIllustration />
			</TabsContent>
			<TabsContent value="term" className="space-y-2">
				<p className="flex items-center gap-1.5 font-medium">
					<SquareTerminal className="size-4" aria-hidden /> Run this in a terminal
				</p>
				<div className="flex items-center gap-2">
					<code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 font-mono text-xs">
						{CMD}
					</code>
					<CopyButton value={CMD} label="Copy command" />
				</div>
				<p className="text-xs text-muted-foreground">
					The line looks like <code className="font-mono">setup token: 7Q2M-…-PB3W</code> (valid 60
					min)
				</p>
				<p className="text-xs text-muted-foreground">
					Running <code className="font-mono">pnpm dev</code>? It’s printed in that terminal.
					Restarting the server issues a new token.
				</p>
			</TabsContent>
		</Tabs>
	)
}

// DESIGN.md → Setup wizard → The gate.
// `autoUnlock`: the page was opened directly (the installer, #212), so a
// `?token=` in the URL unlocks straight away rather than only filling the field.
export function SetupGate({ autoUnlock = false }: { autoUnlock?: boolean }) {
	const router = useRouter()
	const [token, setToken] = useState('')
	const [busy, setBusy] = useState(false)
	const [wrong, setWrong] = useState<{ left: number; dead: boolean } | null>(null)
	const fromUrl = useRef(false)
	const [tab, setTab] = useState<Tab>('docker')
	// The installer (#212) filled the field and the page didn't unlock on load.
	const [fromInstaller, setFromInstaller] = useState(false)
	const installer = fromInstaller && !wrong

	// Docker Desktop is the default; remember the last tab used.
	useEffect(() => {
		try {
			const saved = window.localStorage.getItem(TAB_KEY)
			if (saved === 'docker' || saved === 'term') setTab(saved)
		} catch {}
	}, [])

	function changeTab(t: Tab) {
		setTab(t)
		try {
			window.localStorage.setItem(TAB_KEY, t)
		} catch {}
	}

	async function tryUnlock(value: string) {
		setBusy(true)
		const res = await fetch('/api/setup/unlock', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ token: value }),
		}).catch(() => null)
		setBusy(false)
		if (res?.ok) return router.refresh()
		const j = (await res?.json().catch(() => null)) as {
			triesLeft: number
			dead: boolean
		} | null
		setWrong({ left: j?.triesLeft ?? 0, dead: j?.dead ?? false })
	}

	function submit(e: React.FormEvent) {
		e.preventDefault()
		void tryUnlock(token)
	}

	// Take the token out of the address bar before anything else, so it isn't
	// kept in history or caught in a screenshot. Runs once per page load.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, on load.
	useEffect(() => {
		if (fromUrl.current) return
		fromUrl.current = true
		const { pathname, search, hash } = window.location
		if (!new URLSearchParams(search).has('token')) return
		window.history.replaceState(
			window.history.state,
			'',
			`${pathname}${searchWithoutToken(search)}${hash}`
		)
		const t = tokenFromSearch(search)
		if (!t) return
		setToken(t)
		if (autoUnlock) void tryUnlock(t)
		else setFromInstaller(true)
	}, [])

	return (
		<Card className="mx-auto w-full max-w-[480px] gap-5 p-6">
			<div className="space-y-1">
				<h1 className="text-lg font-semibold">Set up this dashboard</h1>
				<p className="text-sm text-muted-foreground">
					It isn’t connected to a relay yet. To prove you run it,{' '}
					{installer
						? 'unlock it with the one-time setup token.'
						: 'paste the one-time setup token from the container logs.'}
				</p>
			</div>
			{installer ? (
				<p className="flex items-start gap-1.5 rounded-md bg-success/10 px-3 py-2 text-sm text-success">
					<Check className="mt-0.5 size-4 shrink-0" aria-hidden /> The installer found your setup
					token. Click Unlock to continue.
				</p>
			) : (
				<WhereToFind tab={tab} onTab={changeTab} />
			)}
			<form onSubmit={submit} className="space-y-3">
				<label htmlFor="setup-token" className="block space-y-1.5 text-sm font-medium">
					Setup token
					<Input
						id="setup-token"
						autoFocus
						autoComplete="off"
						spellCheck={false}
						value={token}
						onChange={(e) => {
							setToken(e.target.value)
							setFromInstaller(false)
						}}
						placeholder="XXXX-XXXX-XXXX-XXXX"
						aria-invalid={wrong ? true : undefined}
						className={`font-mono ${wrong ? 'border-destructive' : installer ? 'border-success' : ''}`}
					/>
					{installer && (
						<span className="flex items-center gap-1 text-xs font-normal text-success">
							<Check className="size-3" aria-hidden /> Filled in by the installer
						</span>
					)}
				</label>
				{wrong && (
					<p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
						<CircleX className="mt-0.5 size-3.5 shrink-0" aria-hidden />
						{wrong.dead
							? 'That token is used up. Restart the container for a new one.'
							: `That token doesn’t match. Check the logs for a newer one. ${wrong.left} ${wrong.left === 1 ? 'try' : 'tries'} left.`}
					</p>
				)}
				<Button
					type="submit"
					size="lg"
					className="w-full"
					disabled={busy || !token.trim() || wrong?.dead}
				>
					<Lock aria-hidden /> Unlock setup
				</Button>
			</form>
			{installer ? (
				<Collapsible>
					<CollapsibleTrigger className="group flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
						Need to find the token yourself?
						<ChevronDown
							className="size-4 transition-transform group-data-[panel-open]:rotate-180"
							aria-hidden
						/>
					</CollapsibleTrigger>
					<CollapsibleContent className="pt-3">
						<WhereToFind tab={tab} onTab={changeTab} />
					</CollapsibleContent>
				</Collapsible>
			) : (
				<p className="flex items-start gap-1.5 border-t pt-3 text-xs text-muted-foreground">
					<Download className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Used the installer? It opens
					this page with the token already filled in. If it didn’t, use one of the tabs above.
				</p>
			)}
			<p className="text-xs text-muted-foreground">
				The token works once and runs out after 60 minutes. Restart the container for a new one.
				Setting the relay variables in env skips this page entirely.{' '}
				<a
					className="underline"
					href="https://docs.torcato.dev/buzz-dashboard/docs/configuration"
					target="_blank"
					rel="noreferrer"
				>
					Configuration docs
				</a>
			</p>
		</Card>
	)
}

'use client'

import { Check, ChevronDown, Download, KeyRound, Plug, RefreshCcwDot } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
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
	DropdownMenuItem,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { ImportItem, ImportOutcome } from '@/lib/agent-import-view'
import { importCounts, importGroups, selectable } from '@/lib/agent-import-view'
import { nostrExtension, registryWrite, SignError } from '@/lib/nostr-browser'

// DESIGN.md → Agents registry (#217 H): the Import from… menu and the import
// dialog. The dialog previews what the repeatable import (#223) would do, lets
// the owner choose, and applies it as one owner-signed batch. Buzz is the only
// platform for now; the menu lists the rest as "as sources land".

const PLATFORM = 'buzz'

type Load =
	| { state: 'loading' }
	| { state: 'error'; message: string }
	| { state: 'ready'; items: ImportItem[] }

async function loadPreview(signal?: AbortSignal): Promise<ImportItem[]> {
	const res = await fetch(`/api/agents/import/${PLATFORM}`, { signal, cache: 'no-store' })
	const body = (await res.json().catch(() => null)) as {
		agents?: ImportItem[]
		error?: string
	} | null
	if (!res.ok || !body?.agents) throw new Error(body?.error ?? "The relay's agents didn't load.")
	return body.agents
}

/** The header's Import from… button; picking a platform opens the dialog. */
export function ImportMenu({ onPick }: { onPick: () => void }) {
	// The counts need the relay, so they load the first time the menu opens.
	const [items, setItems] = useState<ImportItem[] | null>(null)
	const load = () => {
		if (items === null) loadPreview().then(setItems, () => {})
	}
	const counts = items && importCounts(items)
	return (
		<DropdownMenu onOpenChange={(open) => open && load()}>
			<DropdownMenuTrigger
				render={<Button variant="outline" className="h-11 sm:h-9" />}
				aria-label="Import from…"
			>
				<Download aria-hidden />
				Import from…
				<ChevronDown className="size-3.5" aria-hidden />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-[270px]">
				<DropdownMenuItem className="min-h-11 gap-2 sm:min-h-9" onClick={onPick}>
					<PlatformTile />
					<span className="flex-1">Buzz</span>
					<span className="text-xs text-muted-foreground">
						{counts
							? `${counts.all} agents${counts.new ? ` · ${counts.new} new` : ''}`
							: 'Review agents'}
					</span>
				</DropdownMenuItem>
				<DropdownMenuItem disabled className="min-h-11 gap-2 sm:min-h-9">
					<Plug aria-hidden />
					<span className="flex-1">More platforms</span>
					<span className="text-xs text-muted-foreground">as sources land</span>
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	)
}

function PlatformTile() {
	return (
		<span
			aria-hidden
			className="grid size-[22px] place-items-center rounded-md bg-[#f5b301] text-xs font-bold text-[#06070b]"
		>
			B
		</span>
	)
}

type Tab = 'all' | 'new' | 'differs' | 'up_to_date' | 'held'
// A few Up to date rows show before "+ N more", as in the mockup.
const UP_TO_DATE_SHOWN = 4

export function ImportDialog({
	open,
	onOpenChange,
}: {
	open: boolean
	onOpenChange: (open: boolean) => void
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none sm:max-w-[620px]">
				<div
					aria-hidden
					className="mx-auto -mt-1.5 h-1 w-9 rounded-full bg-foreground/20 sm:hidden"
				/>
				{open && <Body onClose={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function Body({ onClose }: { onClose: () => void }) {
	const router = useRouter()
	const [load, setLoad] = useState<Load>({ state: 'loading' })
	const [tab, setTab] = useState<Tab>('all')
	const [picked, setPicked] = useState<Set<string>>(new Set())
	const [showAllSame, setShowAllSame] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [results, setResults] = useState<ImportOutcome[] | null>(null)

	useEffect(() => {
		const ctl = new AbortController()
		loadPreview(ctl.signal)
			.then((items) => {
				setLoad({ state: 'ready', items })
				// New and Differs start checked; Up to date and held-back rows can't be.
				setPicked(new Set(items.filter(selectable).map((i) => i.pubkey)))
			})
			.catch((err: unknown) => {
				if (ctl.signal.aborted) return
				setLoad({
					state: 'error',
					message: err instanceof Error ? err.message : "The relay's agents didn't load.",
				})
			})
		return () => ctl.abort()
	}, [])

	const items = load.state === 'ready' ? load.items : []
	const counts = importCounts(items)
	const chosen = items.filter((i) => selectable(i) && picked.has(i.pubkey))
	const chosenNew = chosen.filter((i) => i.status === 'new').length
	const chosenUpdate = chosen.length - chosenNew

	const toggle = (pubkey: string) =>
		setPicked((prev) => {
			const next = new Set(prev)
			if (!next.delete(pubkey)) next.add(pubkey)
			return next
		})

	async function run() {
		const n = nostrExtension()
		if (!n) return setError('Importing needs a Nostr signer extension in this browser.')
		setBusy(true)
		setError(null)
		try {
			const answer = (await registryWrite(n, `/api/agents/import/${PLATFORM}`, {
				pubkeys: chosen.map((i) => i.pubkey),
			})) as { results?: ImportOutcome[] } | null
			const out = answer?.results ?? []
			const done = out.filter((r) => r.outcome === 'created' || r.outcome === 'updated').length
			router.refresh()
			if (out.some((r) => r.outcome === 'skipped')) {
				// Stay open: the owner needs to read why some were left out.
				setResults(out)
				setBusy(false)
				return
			}
			toast.success(done === 1 ? '1 agent imported' : `${done} agents imported`)
			onClose()
		} catch (err) {
			setBusy(false)
			setError(err instanceof SignError ? err.message : "The import wasn't saved.")
		}
	}

	if (results) return <Result results={results} onClose={onClose} />

	const groups = importGroups(items)
	const show = (t: Tab[]) => tab === 'all' || t.includes(tab)
	const sameRows =
		showAllSame || tab === 'up_to_date' ? groups.same : groups.same.slice(0, UP_TO_DATE_SHOWN)
	const tabs: [Tab, string, number][] = [
		['all', 'All', counts.all],
		['new', 'New', counts.new],
		['differs', 'Differs', counts.differs],
		['up_to_date', 'Up to date', counts.upToDate],
		...(counts.held ? ([['held', 'Held back', counts.held]] as [Tab, string, number][]) : []),
	]

	return (
		<>
			<DialogHeader>
				<DialogTitle className="flex items-center gap-2.5 text-lg">
					<PlatformTile />
					Import from Buzz
				</DialogTitle>
				<DialogDescription>
					{load.state === 'ready'
						? `${counts.all} agents on the relay. Run this any time: new agents get a record, changed ones can update theirs.`
						: 'Reading the relay…'}
				</DialogDescription>
			</DialogHeader>
			{load.state === 'loading' && <p className="text-sm text-muted-foreground">Loading…</p>}
			{load.state === 'error' && (
				<p role="alert" className="text-sm text-destructive">
					{load.message}
				</p>
			)}
			{load.state === 'ready' &&
				(items.length === 0 ? (
					<p className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">
						No agents on the relay yet. Create one in Buzz Desktop, then reopen this.
					</p>
				) : (
					<>
						<div
							role="tablist"
							aria-label="Show"
							className="inline-flex max-w-full self-start overflow-x-auto rounded-[10px] bg-chip p-[3px]"
						>
							{tabs.map(([key, label, n]) => (
								<button
									key={key}
									type="button"
									role="tab"
									aria-selected={tab === key}
									onClick={() => setTab(key)}
									className={`min-h-11 rounded-lg px-3 text-sm whitespace-nowrap focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:min-h-8 ${tab === key ? 'bg-card font-medium text-foreground ring-1 ring-border' : 'text-muted-foreground'}`}
								>
									{label} {n}
								</button>
							))}
						</div>
						<div className="flex max-h-[420px] flex-col gap-1.5 overflow-y-auto">
							{show(['new']) && groups.new.length > 0 && (
								<>
									<GroupHead>New on Buzz</GroupHead>
									{groups.new.map((i) => (
										<Row key={i.pubkey} item={i} on={picked.has(i.pubkey)} onToggle={toggle} />
									))}
								</>
							)}
							{show(['differs', 'up_to_date']) &&
								(tab === 'all' || tab === 'differs' ? groups.differs.length : 0) +
									(tab === 'all' || tab === 'up_to_date' ? sameRows.length : 0) >
									0 && (
									<>
										<GroupHead>Already in the dashboard</GroupHead>
										{(tab === 'all' || tab === 'differs') &&
											groups.differs.map((i) => (
												<Row key={i.pubkey} item={i} on={picked.has(i.pubkey)} onToggle={toggle} />
											))}
										{(tab === 'all' || tab === 'up_to_date') &&
											sameRows.map((i) => (
												<Row key={i.pubkey} item={i} on={false} onToggle={toggle} />
											))}
										{tab === 'all' && !showAllSame && groups.same.length > UP_TO_DATE_SHOWN && (
											<button
												type="button"
												onClick={() => setShowAllSame(true)}
												className="self-start rounded-md px-3 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
											>
												+ {groups.same.length - UP_TO_DATE_SHOWN} more up to date
											</button>
										)}
									</>
								)}
							{show(['held']) && groups.held.length > 0 && (
								<>
									<GroupHead>Skipped</GroupHead>
									{groups.held.map((i) => (
										<Row key={i.pubkey} item={i} on={false} onToggle={toggle} />
									))}
								</>
							)}
						</div>
					</>
				))}
			<p className="flex items-start gap-1.5 border-t pt-3 text-xs text-muted-foreground">
				<KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
				Import only reads. Nothing on Buzz changes, and new records link to their Buzz agent
				automatically.
			</p>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
			<DialogFooter className="items-center max-sm:flex-col-reverse">
				<span className="text-xs text-muted-foreground sm:mr-auto" aria-live="polite">
					{load.state === 'ready' && summary(chosenNew, chosenUpdate)}
				</span>
				<Button type="button" variant="ghost" className="h-11 sm:h-8" onClick={onClose}>
					Cancel
				</Button>
				<Button
					type="button"
					className="h-11 sm:h-8"
					disabled={busy || load.state !== 'ready' || chosen.length === 0}
					onClick={() => void run()}
				>
					<Download aria-hidden />
					{busy ? 'Importing…' : `Import ${chosen.length}`}
				</Button>
			</DialogFooter>
		</>
	)
}

function summary(created: number, updated: number) {
	const parts = [created && `${created} new`, updated && `${updated} update`].filter(Boolean)
	return parts.length ? parts.join(' · ') : 'Nothing selected'
}

function GroupHead({ children }: { children: string }) {
	return <p className="mx-0.5 mt-1.5 text-[11px] tracking-wider text-faint uppercase">{children}</p>
}

const BADGE = {
	new: { label: 'New', tone: 'bg-success/12 text-success', action: 'Create record' },
	differs: { label: 'Differs', tone: 'bg-warning/13 text-warning', action: 'Update record' },
	up_to_date: {
		label: 'Up to date',
		tone: 'bg-chip text-muted-foreground',
		action: 'Nothing to do',
	},
	held: { label: 'Skipped', tone: 'bg-destructive/12 text-destructive', action: 'Not imported' },
} as const

const FIELD = { name: 'Name', about: 'About', picture: 'picture' } as const

function noteOf(i: ImportItem): string {
	if (i.reason) return i.reason[0]?.toUpperCase() + i.reason.slice(1)
	if (i.status === 'differs') {
		const fields = i.diff.map((d) => FIELD[d.field])
		return `Differs in ${fields.join(', ')} · takes the Buzz values`
	}
	if (i.status === 'new' && !i.hasAbout && !i.picture) {
		return 'No profile yet · imports with its name from the relay'
	}
	if (i.status === 'new') return 'On Buzz, not in the dashboard yet'
	return 'Matches its record'
}

function Row({
	item: i,
	on,
	onToggle,
}: {
	item: ImportItem
	on: boolean
	onToggle: (pubkey: string) => void
}) {
	const kind = i.status === 'collision' || i.status === 'archived' ? 'held' : i.status
	const badge = BADGE[kind]
	const can = selectable(i)
	return (
		<label
			className={`flex min-h-11 items-center gap-3 rounded-xl border px-3 py-2 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 ${can ? 'cursor-pointer' : 'cursor-default opacity-60'} ${on ? 'border-primary/50 bg-primary/7' : ''}`}
		>
			<input
				type="checkbox"
				className="sr-only"
				checked={on}
				disabled={!can}
				onChange={() => onToggle(i.pubkey)}
			/>
			<span
				aria-hidden
				className={`grid size-4 shrink-0 place-items-center rounded-[5px] border-[1.5px] ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/30'}`}
			>
				{on && <Check className="size-3" strokeWidth={3} />}
			</span>
			<Face picture={i.picture} name={i.name} />
			<span className="min-w-0 flex-1">
				<span className="flex flex-wrap items-center gap-2 font-medium">
					<span className="truncate">{i.name}</span>
					<span
						className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.tone}`}
					>
						{kind === 'differs' && <RefreshCcwDot className="size-3" aria-hidden />}
						{kind === 'up_to_date' && <Check className="size-3" aria-hidden />}
						{badge.label}
					</span>
				</span>
				<span className="block text-xs text-muted-foreground">{noteOf(i)}</span>
			</span>
			<span className="hidden shrink-0 text-xs text-muted-foreground sm:block">{badge.action}</span>
		</label>
	)
}

function Face({ picture, name }: { picture: string | null; name: string }) {
	const [failed, setFailed] = useState(false)
	return picture && !failed ? (
		// biome-ignore lint/performance/noImgElement: a relay-hosted avatar at 36px; next/image would need the host allow-listed.
		<img
			src={picture}
			alt=""
			className="size-9 shrink-0 rounded-[9px] bg-muted object-cover ring-1 ring-border"
			referrerPolicy="no-referrer"
			loading="lazy"
			onError={() => setFailed(true)}
		/>
	) : (
		<span
			aria-hidden
			className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-muted text-sm font-medium ring-1 ring-border"
		>
			{name.slice(0, 2).toUpperCase() || '?'}
		</span>
	)
}

function Result({ results, onClose }: { results: ImportOutcome[]; onClose: () => void }) {
	const done = results.filter((r) => r.outcome === 'created' || r.outcome === 'updated')
	const skipped = results.filter((r) => r.outcome === 'skipped')
	return (
		<>
			<DialogHeader>
				<DialogTitle className="text-lg">
					{done.length === 1 ? '1 agent imported' : `${done.length} agents imported`}
				</DialogTitle>
				<DialogDescription>
					{skipped.length === 1 ? '1 agent was' : `${skipped.length} agents were`} left out. Fix the
					reason and run the import again.
				</DialogDescription>
			</DialogHeader>
			<ul className="space-y-1.5">
				{skipped.map((r) => (
					<li key={r.pubkey} className="rounded-xl border px-3 py-2 text-sm">
						<span className="font-medium">{r.name}</span>
						<span className="block text-xs text-muted-foreground">{r.reason}</span>
					</li>
				))}
			</ul>
			<DialogFooter>
				<Button type="button" className="h-11 sm:h-8" onClick={onClose}>
					Done
				</Button>
			</DialogFooter>
		</>
	)
}

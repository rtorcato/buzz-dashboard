'use client'

import {
	Check,
	ChevronRight,
	CircleDashed,
	Copy,
	FileJson,
	Link2,
	RefreshCcwDot,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { CopyAgentDialog } from '@/components/copy-agent-dialog'
import { LinkBuzzDialog } from '@/components/link-buzz-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { BuzzSyncState } from '@/lib/agent-buzz-links'
import { changesText, driftBadge, fieldLabel, shortSha } from '@/lib/agent-copy'
import type { AgentView } from '@/lib/agent-export'
import type { FieldDiff } from '@/lib/agent-sync'
import { copyText } from '@/lib/clipboard'
import { nostrExtension, registryWrite, SignError } from '@/lib/nostr-browser'
import { npubEncode } from '@/lib/npub'

// DESIGN.md → Agents registry (#217): the record's Buzz state on the agent
// page and in Edit record. `sync` is null when the relay can't be read; then
// nothing here claims the record is in or out of sync.

export type SyncState = Pick<BuzzSyncState, 'revision' | 'link' | 'relay' | 'drift' | 'inSync'>

/** The amber "Out of sync" badge for the hero; nothing when in sync or unlinked. */
export function DriftBadge({ sync }: { sync: SyncState | null }) {
	if (!sync?.link || sync.drift.length === 0) return null
	return (
		<a
			href="#drift"
			className="inline-flex h-7 items-center gap-1.5 rounded-full bg-warning/12 px-2.5 text-xs font-medium text-warning outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
		>
			<RefreshCcwDot className="size-3.5" aria-hidden />
			Out of sync
			<span className="sr-only">: {driftBadge(sync.drift)}</span>
		</a>
	)
}

/** "Copy to…" in the hero. */
export function CopyToButton({ agent }: { agent: AgentView }) {
	const [open, setOpen] = useState(false)
	return (
		<>
			<Button
				type="button"
				variant="outline"
				className="h-11 rounded-[10px] sm:h-9"
				onClick={() => setOpen(true)}
			>
				<Copy aria-hidden />
				Copy to…
			</Button>
			<CopyAgentDialog agent={agent} open={open} onOpenChange={setOpen} />
		</>
	)
}

/** The "This record" vs "On Buzz now" card, with its three actions. */
export function DriftCard({ agent, sync }: { agent: AgentView; sync: SyncState | null }) {
	const router = useRouter()
	const [busy, setBusy] = useState<'use_relay' | 'mark_synced' | null>(null)
	const [error, setError] = useState<string | null>(null)
	if (!sync?.link || !sync.relay || sync.drift.length === 0) return null
	const { relay, drift } = sync

	async function act(action: 'use_relay' | 'mark_synced') {
		const n = nostrExtension()
		if (!n) return setError('This needs a Nostr signer extension in this browser.')
		setBusy(action)
		setError(null)
		try {
			await registryWrite(n, `/api/agents/${agent.slug}/buzz`, {
				action,
				base_revision: sync?.revision,
			})
			toast.success(action === 'use_relay' ? 'Record updated from Buzz' : 'Marked as synced')
			router.refresh()
		} catch (err) {
			setError(err instanceof SignError ? err.message : "That wasn't saved.")
		} finally {
			setBusy(null)
		}
	}

	const shown = (f: FieldDiff['field']) => drift.find((d) => d.field === f)
	return (
		<Card
			id="drift"
			className="scroll-mt-4 gap-4 border-warning/35 bg-warning/5 p-5"
			aria-labelledby="drift-title"
		>
			<div className="flex flex-wrap items-center gap-3">
				<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/14 text-warning">
					<RefreshCcwDot className="size-4" aria-hidden />
				</span>
				<div className="min-w-0 flex-1 basis-64">
					<h2 id="drift-title" className="font-semibold">
						Buzz shows an older profile
					</h2>
					<p className="text-sm text-muted-foreground">
						{agent.name}&apos;s relay profile differs from this record in {drift.length}{' '}
						{drift.length === 1 ? 'field' : 'fields'}. Copy them into Buzz Desktop to match.
					</p>
				</div>
				<div className="flex w-full flex-wrap gap-2 sm:w-auto">
					<Button
						type="button"
						variant="outline"
						className="h-11 sm:h-9"
						disabled={busy !== null}
						onClick={() => void act('use_relay')}
					>
						{busy === 'use_relay' ? 'Updating…' : 'Use relay values'}
					</Button>
					<Button
						type="button"
						className="h-11 sm:h-9"
						onClick={async () =>
							(await copyText(changesText(agent, drift)))
								? toast.success('Changes copied')
								: toast.error("The browser wouldn't copy. Open Copy to… and copy each field.")
						}
					>
						<Copy aria-hidden />
						Copy changes
					</Button>
				</div>
			</div>
			<div className="overflow-x-auto">
				<table className="w-full min-w-[520px] border-separate border-spacing-x-4 border-spacing-y-3 text-left text-sm">
					<caption className="sr-only">This record against Buzz</caption>
					<thead className="text-xs text-muted-foreground">
						<tr>
							<th scope="col" className="w-[88px] p-0 font-normal">
								Field
							</th>
							<th scope="col" className="p-0 font-normal">
								This record
							</th>
							<th scope="col" className="p-0 font-normal">
								On Buzz now
							</th>
						</tr>
					</thead>
					<tbody className="align-middle">
						{(['picture', 'about', 'name'] as const).map((f) => {
							const d = shown(f)
							return (
								<tr key={f}>
									<th scope="row" className="p-0 font-normal text-muted-foreground">
										{fieldLabel(f)}
									</th>
									{!d ? (
										<td colSpan={2} className="p-0 text-xs text-muted-foreground">
											<span className="flex items-center gap-1.5">
												<Check className="size-3.5 text-success" aria-hidden />
												Matches
											</span>
										</td>
									) : f === 'picture' ? (
										<>
											<Cell>
												<Thumb src={agent.avatarPath} />
												<span className="font-mono text-xs text-muted-foreground">
													sha {shortSha(agent.avatarSha256)}
												</span>
											</Cell>
											<Cell>
												<Thumb src={relay.picture} />
												<span className="font-mono text-xs text-muted-foreground">
													{relay.picture ? 'relay picture' : 'none'}
												</span>
											</Cell>
										</>
									) : (
										<>
											<Cell>{d.record || <em className="text-muted-foreground">empty</em>}</Cell>
											<Cell muted>{d.relay || <em>empty</em>}</Cell>
										</>
									)}
								</tr>
							)
						})}
					</tbody>
				</table>
			</div>
			<div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
				<span className="mr-auto">
					Checked against the relay profile when this page loaded. Picture compared by image hash.
				</span>
				<Button
					type="button"
					variant="ghost"
					className="h-11 sm:h-8"
					disabled={busy !== null}
					onClick={() => void act('mark_synced')}
				>
					<Check aria-hidden />
					{busy === 'mark_synced' ? 'Saving…' : 'Mark as synced'}
				</Button>
			</div>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
		</Card>
	)
}

function Cell({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
	return (
		<td className={`min-w-0 p-0 ${muted ? 'text-muted-foreground' : ''}`}>
			<div className="flex min-w-0 items-center gap-2">{children}</div>
		</td>
	)
}

function Thumb({ src }: { src: string | null }) {
	return src ? (
		// biome-ignore lint/performance/noImgElement: a 28px avatar; next/image would proxy it.
		<img
			src={src}
			alt=""
			className="size-7 shrink-0 rounded-[7px] bg-muted object-cover ring-1 ring-border"
			referrerPolicy="no-referrer"
			loading="lazy"
		/>
	) : (
		<span aria-hidden className="size-7 shrink-0 rounded-[7px] border border-dashed" />
	)
}

/** The Platforms card in Edit record. */
export function PlatformsCard({ agent, sync }: { agent: AgentView; sync: SyncState | null }) {
	const [copyTab, setCopyTab] = useState<'desktop' | 'other' | null>(null)
	const [linking, setLinking] = useState(false)
	const link = sync?.link ?? null
	const drifted = link !== null && (sync?.drift.length ?? 0) > 0
	const npub = link ? npubEncode(link.pubkey) : null
	return (
		<Card className="gap-3 p-5">
			<h2 className="text-[15px] font-semibold">Platforms</h2>
			<div className="flex items-center gap-3 rounded-xl border bg-background/60 p-3">
				<span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#f5b301] font-bold text-[#06070b]">
					B
				</span>
				<div className="min-w-0 flex-1">
					<p className="font-medium">Buzz</p>
					<p className="truncate font-mono text-xs text-muted-foreground">
						{npub ? `${npub.slice(0, 10)}…${npub.slice(-5)}` : 'Not created yet'}
					</p>
				</div>
				{link === null ? (
					<span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-chip px-2.5 py-1 text-xs font-medium text-muted-foreground">
						<CircleDashed className="size-3.5" aria-hidden />
						Not on Buzz yet
					</span>
				) : drifted ? (
					<span className="shrink-0 rounded-full bg-warning/12 px-2.5 py-1 text-xs font-medium text-warning">
						Out of sync
					</span>
				) : sync?.relay ? (
					<span className="shrink-0 rounded-full bg-success/12 px-2.5 py-1 text-xs font-medium text-success">
						In sync
					</span>
				) : (
					<span className="shrink-0 rounded-full bg-chip px-2.5 py-1 text-xs font-medium text-muted-foreground">
						Not on the relay
					</span>
				)}
			</div>
			{link === null && (
				<p className="text-xs text-muted-foreground">
					Create the agent, then copy it into Buzz Desktop. Link it here once Desktop has made its
					key.
				</p>
			)}
			<Button
				type="button"
				variant="outline"
				className="h-11 w-full sm:h-9"
				onClick={() => setCopyTab('desktop')}
			>
				<Copy aria-hidden />
				{drifted ? 'Copy changes to Buzz Desktop' : 'Copy to Buzz Desktop'}
			</Button>
			{link === null && sync && (
				<Button
					type="button"
					variant="outline"
					className="h-11 w-full sm:h-9"
					onClick={() => setLinking(true)}
				>
					<Link2 aria-hidden />
					Link to a Buzz agent
				</Button>
			)}
			<button
				type="button"
				onClick={() => setCopyTab('other')}
				className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-dashed p-3 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
			>
				<FileJson className="size-4 shrink-0 text-muted-foreground" aria-hidden />
				<span className="min-w-0 flex-1">
					<span className="block font-medium">Other platforms</span>
					<span className="block text-xs text-muted-foreground">JSON or Markdown export</span>
				</span>
				<ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
			</button>
			<CopyAgentDialog
				agent={agent}
				open={copyTab !== null}
				onOpenChange={(o) => !o && setCopyTab(null)}
				initialTab={copyTab ?? 'desktop'}
			/>
			<LinkBuzzDialog
				slug={agent.slug}
				name={agent.name}
				open={linking}
				onOpenChange={setLinking}
			/>
		</Card>
	)
}

'use client'

import { Info, Link2 } from 'lucide-react'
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
import type { BuzzSyncState } from '@/lib/agent-buzz-links'
import { nostrExtension, registryWrite, SignError } from '@/lib/nostr-browser'
import { npubEncode } from '@/lib/npub'

// DESIGN.md → Agents registry (#217): "Link to a Buzz agent". Lists only relay
// agents no record owns yet, likely matches first. Linking is one owner-signed
// write against the revision the dialog loaded.

type Candidate = BuzzSyncState['candidates'][number]
type Load =
	| { state: 'loading' }
	| { state: 'error'; message: string }
	| { state: 'ready'; revision: number; candidates: Candidate[] }

export function LinkBuzzDialog({
	slug,
	name,
	open,
	onOpenChange,
}: {
	slug: string
	name: string
	open: boolean
	onOpenChange: (open: boolean) => void
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none sm:max-w-[520px]">
				{open && <Body slug={slug} name={name} onClose={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function Body({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
	const router = useRouter()
	const [load, setLoad] = useState<Load>({ state: 'loading' })
	const [picked, setPicked] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		const ctl = new AbortController()
		fetch(`/api/agents/${slug}/buzz`, { signal: ctl.signal, cache: 'no-store' })
			.then(async (r) => {
				const body = (await r.json().catch(() => null)) as
					| (BuzzSyncState & { error?: string })
					| null
				if (!r.ok || !body) throw new Error(body?.error ?? "The relay's agents didn't load.")
				setLoad({ state: 'ready', revision: body.revision, candidates: body.candidates })
				setPicked(body.candidates[0]?.pubkey ?? null)
			})
			.catch((err: unknown) => {
				if (ctl.signal.aborted) return
				setLoad({
					state: 'error',
					message: err instanceof Error ? err.message : "The relay's agents didn't load.",
				})
			})
		return () => ctl.abort()
	}, [slug])

	async function link() {
		if (load.state !== 'ready' || !picked) return
		const n = nostrExtension()
		if (!n) return setError('Linking needs a Nostr signer extension in this browser.')
		setBusy(true)
		setError(null)
		try {
			await registryWrite(n, `/api/agents/${slug}/buzz`, {
				action: 'link',
				pubkey: picked,
				base_revision: load.revision,
			})
			toast.success(`${name} linked`)
			onClose()
			router.refresh()
		} catch (err) {
			setBusy(false)
			setError(err instanceof SignError ? err.message : "The link wasn't saved.")
		}
	}

	return (
		<>
			<DialogHeader>
				<DialogTitle className="text-lg">Link {name} to a Buzz agent</DialogTitle>
				<DialogDescription>
					Pick the agent you just created in Buzz Desktop. Only agents not linked to a record are
					listed.
				</DialogDescription>
			</DialogHeader>
			{load.state === 'loading' && <p className="text-sm text-muted-foreground">Loading…</p>}
			{load.state === 'error' && (
				<p role="alert" className="text-sm text-destructive">
					{load.message}
				</p>
			)}
			{load.state === 'ready' &&
				(load.candidates.length === 0 ? (
					<p className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">
						Every agent on the relay is already linked to a record. Create {name} in Buzz Desktop
						first, then reopen this.
					</p>
				) : (
					<fieldset className="min-w-0 space-y-2 border-0 p-0">
						<legend className="sr-only">Buzz agents</legend>
						{load.candidates.map((c) => (
							<Pick
								key={c.pubkey}
								c={c}
								on={picked === c.pubkey}
								onPick={() => setPicked(c.pubkey)}
							/>
						))}
					</fieldset>
				))}
			<p className="flex items-start gap-1.5 text-xs text-muted-foreground">
				<Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
				Once linked, the dashboard compares this record with the relay profile and shows Out of sync
				when they differ.
			</p>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
			<DialogFooter>
				<Button type="button" variant="ghost" className="h-11 sm:h-8" onClick={onClose}>
					Cancel
				</Button>
				<Button
					type="button"
					className="h-11 sm:h-8"
					disabled={busy || load.state !== 'ready' || !picked}
					onClick={() => void link()}
				>
					<Link2 aria-hidden />
					{busy ? 'Linking…' : 'Link'}
				</Button>
			</DialogFooter>
		</>
	)
}

function Pick({ c, on, onPick }: { c: Candidate; on: boolean; onPick: () => void }) {
	const npub = npubEncode(c.pubkey)
	const both = c.match.name && c.match.picture
	return (
		<label
			className={`flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left has-focus-visible:ring-3 has-focus-visible:ring-ring/50 ${on ? 'border-primary bg-primary/8' : 'hover:bg-muted'}`}
		>
			<input type="radio" name="buzz-agent" className="sr-only" checked={on} onChange={onPick} />
			<span
				aria-hidden
				className={`size-4 shrink-0 rounded-full border ${on ? 'border-primary bg-primary shadow-[inset_0_0_0_3px_var(--card)]' : ''}`}
			/>
			<Face picture={c.picture} name={c.name} />
			<span className="min-w-0 flex-1">
				<span className="flex flex-wrap items-center gap-2 font-medium">
					{c.name}
					{c.match.name && (
						<span className="rounded-full bg-success/12 px-2 py-0.5 text-[11px] font-medium text-success">
							{both ? 'Name and picture match' : 'Name matches'}
						</span>
					)}
					{!c.match.name && c.picture === null && (
						<span className="rounded-full bg-chip px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
							No profile yet
						</span>
					)}
				</span>
				<span className="block truncate font-mono text-xs text-muted-foreground" title={npub}>
					{npub.slice(0, 12)}…{npub.slice(-5)}
				</span>
			</span>
		</label>
	)
}

function Face({ picture, name }: { picture: string | null; name: string }) {
	return picture ? (
		// biome-ignore lint/performance/noImgElement: a relay-hosted avatar at 36px; next/image would need the host allow-listed.
		<img
			src={picture}
			alt=""
			className="size-9 shrink-0 rounded-[9px] bg-muted object-cover ring-1 ring-border"
			referrerPolicy="no-referrer"
			loading="lazy"
		/>
	) : (
		<span
			aria-hidden
			className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-muted text-sm font-medium ring-1 ring-border"
		>
			{name.slice(0, 1).toUpperCase() || '?'}
		</span>
	)
}

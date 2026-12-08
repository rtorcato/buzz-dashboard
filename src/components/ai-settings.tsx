'use client'

import { CircleAlert, CircleCheck, KeyRound, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { AI_KINDS, type AiKind, KIND_LABEL, needsKey, type PublicAi } from '@/lib/ai-config'

// DESIGN.md → Settings → AI (#246). Your AIs: add one (the key is checked and
// the provider's models listed), see Working / Not reachable, pick the default,
// and choose whether it may see PR diffs. A key goes to the server once and
// only its last four characters ever come back.

type Api = { ais?: PublicAi[]; error?: string; ok?: boolean; models?: string[] }

async function call(body: object): Promise<Api> {
	try {
		const res = await fetch('/api/ai/config', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
		})
		const json = (await res.json().catch(() => ({}))) as Api
		if (res.status === 403) return { error: 'Sign in as the owner first.' }
		return json
	} catch {
		return { error: 'Couldn’t reach the dashboard. Try again.' }
	}
}

type Status = 'checking' | 'working' | { error: string }

export function AiSettings({
	ais: initial,
	available,
}: {
	ais: PublicAi[]
	/** False when keys can't be stored here: the form says so instead of keeping one. */
	available: boolean
}) {
	const router = useRouter()
	const [ais, setAis] = useState(initial)
	const [status, setStatus] = useState<Record<string, Status>>({})
	const [adding, setAdding] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const check = useCallback(async (id: string) => {
		setStatus((s) => ({ ...s, [id]: 'checking' }))
		const r = await call({ op: 'status', id })
		setStatus((s) => ({ ...s, [id]: r.ok ? 'working' : { error: r.error ?? 'Not reachable.' } }))
	}, [])

	useEffect(() => {
		for (const a of initial) void check(a.id)
	}, [initial, check])

	const apply = async (body: object) => {
		setError(null)
		const r = await call(body)
		if (r.ais) {
			setAis(r.ais)
			router.refresh()
		} else setError(r.error ?? 'That did not save.')
		return r
	}

	return (
		<div className="space-y-4">
			{!available && (
				<p
					role="alert"
					className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning"
				>
					<CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
					Keys can’t be stored here: the history database or BUZZ_PRIVATE_KEY isn’t set. Nothing is
					kept in plain text, so Your AI stays off until both are set.
				</p>
			)}
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
			<Card className="gap-0 py-0">
				<div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6">
					<h3 className="flex items-center gap-2 font-medium">
						<Sparkles className="size-4 text-muted-foreground" aria-hidden />
						Your AI
					</h3>
					<Button size="sm" onClick={() => setAdding(true)} disabled={!available}>
						<Plus aria-hidden />
						Add an AI
					</Button>
				</div>
				{ais.length === 0 ? (
					<p className="border-t px-4 py-6 text-sm text-muted-foreground sm:px-6">
						No AI yet. Add Anthropic, OpenAI, Ollama or any OpenAI-compatible endpoint, then ask it
						about an issue or PR. Answers stay private to you.
					</p>
				) : (
					<ul className="divide-y border-t">
						{ais.map((a) => (
							<AiRow
								key={a.id}
								ai={a}
								status={status[a.id]}
								onCheck={() => check(a.id)}
								apply={apply}
							/>
						))}
					</ul>
				)}
			</Card>
			<p className="text-xs text-muted-foreground">
				Keys are encrypted on the dashboard server and never sent back to the browser. A question
				sends the item’s title, labels, body and last 20 comments to the AI’s provider (a local
				Ollama stays on this server). PR diffs go only for an AI whose switch is on.
			</p>
			{adding && (
				<AddDialog
					onClose={() => setAdding(false)}
					onAdded={(next) => {
						setAis(next)
						setAdding(false)
						router.refresh()
					}}
				/>
			)}
		</div>
	)
}

function AiRow({
	ai,
	status,
	onCheck,
	apply,
}: {
	ai: PublicAi
	status: Status | undefined
	onCheck: () => void
	apply: (body: object) => Promise<Api>
}) {
	const [rekey, setRekey] = useState('')
	const [open, setOpen] = useState(ai.rekey)
	const bad = ai.rekey ? 'Enter the key again' : typeof status === 'object' ? status.error : null
	return (
		<li className="space-y-3 px-4 py-4 sm:px-6">
			<div className="flex flex-wrap items-center gap-3">
				<span className="grid size-8 place-items-center rounded-md border bg-muted text-xs font-medium">
					AI
				</span>
				<div className="min-w-0 flex-1">
					<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
						{ai.name}
						{ai.isDefault && (
							<span className="rounded-full border px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
								Default
							</span>
						)}
					</p>
					<p className="truncate text-xs text-muted-foreground">
						{KIND_LABEL[ai.kind]} · {ai.model}
						{ai.hint && (
							<>
								{' · key ending '}
								<span className="font-mono">{ai.hint}</span>
							</>
						)}
					</p>
				</div>
				<span
					role="status"
					className={
						bad
							? 'flex items-center gap-1 text-xs text-warning'
							: 'flex items-center gap-1 text-xs text-muted-foreground'
					}
				>
					{bad ? (
						<CircleAlert className="size-3.5" aria-hidden />
					) : status === 'working' ? (
						<CircleCheck className="size-3.5 text-success" aria-hidden />
					) : null}
					{bad ? `Not reachable: ${bad}` : status === 'working' ? 'Working' : 'Checking…'}
				</span>
			</div>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
				{/* biome-ignore lint/a11y/noLabelWithoutControl: wraps its control, which Biome can't see through */}
				<label className="flex items-center gap-2">
					<Switch
						checked={ai.canSeeDiffs}
						onCheckedChange={(v) => apply({ op: 'update', id: ai.id, canSeeDiffs: v })}
						aria-label={`${ai.name} can see PR diffs`}
					/>
					Can see PR diffs
				</label>
				{!ai.isDefault && (
					<Button variant="ghost" size="sm" onClick={() => apply({ op: 'default', id: ai.id })}>
						Make default
					</Button>
				)}
				<Button variant="ghost" size="sm" onClick={onCheck}>
					Check
				</Button>
				{needsKey(ai.kind) && (
					<Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
						<KeyRound aria-hidden />
						Replace key
					</Button>
				)}
				<Button
					variant="ghost"
					size="sm"
					className="ml-auto text-destructive"
					onClick={() => apply({ op: 'remove', id: ai.id })}
					aria-label={`Remove ${ai.name}`}
				>
					<Trash2 aria-hidden />
					Remove
				</Button>
			</div>
			{open && needsKey(ai.kind) && (
				<form
					className="flex flex-wrap gap-2"
					onSubmit={async (e) => {
						e.preventDefault()
						const r = await apply({ op: 'update', id: ai.id, key: rekey })
						if (r.ais) {
							setRekey('')
							setOpen(false)
							onCheck()
						}
					}}
				>
					<Input
						type="password"
						autoComplete="off"
						value={rekey}
						onChange={(e) => setRekey(e.target.value)}
						placeholder="New key"
						aria-label={`New key for ${ai.name}`}
						className="max-w-xs"
					/>
					<Button type="submit" size="sm" disabled={!rekey.trim()}>
						Save key
					</Button>
				</form>
			)}
		</li>
	)
}

const URL_HINT: Partial<Record<AiKind, string>> = {
	ollama: 'http://localhost:11434',
	compatible: 'https://api.example.com/v1',
}

function AddDialog({
	onClose,
	onAdded,
}: {
	onClose: () => void
	onAdded: (ais: PublicAi[]) => void
}) {
	const [kind, setKind] = useState<AiKind>('anthropic')
	const [name, setName] = useState('')
	const [baseUrl, setBaseUrl] = useState('')
	const [key, setKey] = useState('')
	const [models, setModels] = useState<string[] | null>(null)
	const [model, setModel] = useState('')
	const [canSeeDiffs, setCanSeeDiffs] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const custom = kind === 'ollama' || kind === 'compatible'

	const reset = (fn: () => void) => {
		fn()
		setModels(null)
		setModel('')
	}

	const verify = async () => {
		setBusy(true)
		setError(null)
		const r = await call({ op: 'check', kind, baseUrl: custom ? baseUrl : null, key })
		setBusy(false)
		if (!r.ok || !r.models) return setError(r.error ?? 'Not reachable.')
		setModels(r.models)
		setModel(r.models[0] ?? '')
		if (!name.trim()) setName(KIND_LABEL[kind])
		if (r.models.length === 0) setError('Connected, but it lists no models. Type one below.')
	}

	const save = async () => {
		setBusy(true)
		setError(null)
		const r = await call({
			op: 'add',
			ai: { name, kind, baseUrl: custom ? baseUrl : null, model, canSeeDiffs },
			key,
		})
		setBusy(false)
		if (r.ais) onAdded(r.ais)
		else setError(r.error ?? 'That did not save.')
	}

	return (
		<Dialog open onOpenChange={(o) => !o && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Add an AI</DialogTitle>
					<DialogDescription>
						The key is checked first, then stored encrypted on this server.
					</DialogDescription>
				</DialogHeader>
				<form
					className="space-y-3"
					onSubmit={(e) => {
						e.preventDefault()
						void (models ? save() : verify())
					}}
				>
					<label className="block space-y-1 text-sm">
						Provider
						<select
							value={kind}
							onChange={(e) => reset(() => setKind(e.target.value as AiKind))}
							className="h-9 w-full rounded-md border bg-transparent px-2"
						>
							{AI_KINDS.map((k) => (
								<option key={k} value={k} className="bg-popover">
									{KIND_LABEL[k]}
								</option>
							))}
						</select>
					</label>
					{custom && (
						<label htmlFor="ai-endpoint" className="block space-y-1 text-sm">
							Endpoint URL
							<Input
								id="ai-endpoint"
								value={baseUrl}
								onChange={(e) => reset(() => setBaseUrl(e.target.value))}
								placeholder={URL_HINT[kind]}
								required
							/>
						</label>
					)}
					{/* biome-ignore lint/a11y/noLabelWithoutControl: wraps its control, which Biome can't see through */}
					<label className="block space-y-1 text-sm">
						{needsKey(kind) ? 'API key' : 'API key (optional)'}
						<Input
							type="password"
							autoComplete="off"
							value={key}
							onChange={(e) => reset(() => setKey(e.target.value))}
							required={needsKey(kind)}
						/>
					</label>
					{models && (
						<>
							{/* biome-ignore lint/a11y/noLabelWithoutControl: wraps its control, which Biome can't see through */}
							<label className="block space-y-1 text-sm">
								Model
								{models.length > 0 ? (
									<select
										value={model}
										onChange={(e) => setModel(e.target.value)}
										className="h-9 w-full rounded-md border bg-transparent px-2"
									>
										{models.map((m) => (
											<option key={m} value={m} className="bg-popover">
												{m}
											</option>
										))}
									</select>
								) : (
									<Input value={model} onChange={(e) => setModel(e.target.value)} required />
								)}
							</label>
							{/* biome-ignore lint/a11y/noLabelWithoutControl: wraps its control, which Biome can't see through */}
							<label className="block space-y-1 text-sm">
								Name
								<Input
									value={name}
									onChange={(e) => setName(e.target.value)}
									maxLength={40}
									required
								/>
							</label>
							{/* biome-ignore lint/a11y/noLabelWithoutControl: wraps its control, which Biome can't see through */}
							<label className="flex items-center gap-2 text-sm">
								<Switch checked={canSeeDiffs} onCheckedChange={setCanSeeDiffs} />
								Can see PR diffs (off by default)
							</label>
						</>
					)}
					{error && (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					)}
					<div className="flex justify-end gap-2">
						<Button type="button" variant="ghost" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={busy || (models !== null && !model.trim())}>
							{busy ? 'Working…' : models ? 'Add' : 'Check key'}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	)
}

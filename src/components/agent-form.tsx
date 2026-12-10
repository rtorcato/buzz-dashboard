'use client'

import { Check, Crop, Trash2, Upload } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { PlatformsCard, type SyncState } from '@/components/agent-sync-card'
import { AvatarCropDialog } from '@/components/avatar-crop-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { AgentView } from '@/lib/agent-export'
import {
	changedFields,
	createBody,
	EMPTY_VALUES,
	type FormValues,
	LABELS,
	LIMITS,
	lineCount,
	patchBody,
	slugPreview,
	validate,
	valuesFromAgent,
} from '@/lib/agent-form'
import { avatarUpload, nostrExtension, registryWrite, SignError } from '@/lib/nostr-browser'

// DESIGN.md → Agents registry (#217): New agent and Edit record. The record is
// the source of truth; nothing here talks to Buzz. A save is one owner-signed
// write (NIP-98) to the registry, against the revision the page loaded.

export type Option = { value: string; label: string }

const NONE = '__none__'
const avatarSrc = (sha: string) => (sha ? `/api/agents/avatars/${sha}.png` : null)

export function AgentForm({
	agent,
	projects,
	channels,
	sync = null,
}: {
	/** The record being edited; undefined for New agent. */
	agent?: AgentView
	/** Its Buzz link and drift; null when the relay can't be read. */
	sync?: SyncState | null
	projects: Option[]
	channels: Option[]
}) {
	const router = useRouter()
	const editing = agent !== undefined
	const [initial] = useState<FormValues>(() => (agent ? valuesFromAgent(agent) : EMPTY_VALUES))
	const [v, setV] = useState<FormValues>(initial)
	const [shown, setShown] = useState(false)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [cropSrc, setCropSrc] = useState<string | null>(null)
	const [uploading, setUploading] = useState(false)
	const [done, setDone] = useState(false)
	const file = useRef<HTMLInputElement | null>(null)
	const objectUrl = useRef<string | null>(null)
	const errors = validate(v)
	const changed = editing ? changedFields(initial, v) : []
	const dirty = editing ? changed.length > 0 : v.name.trim() !== ''
	const set = <K extends keyof FormValues>(k: K, val: FormValues[K]) => {
		setV((cur) => ({ ...cur, [k]: val }))
		setError(null)
	}

	// Leaving with unsaved edits asks first; a finished save doesn't.
	useEffect(() => {
		if (!dirty || done) return
		const unload = (e: BeforeUnloadEvent) => e.preventDefault()
		window.addEventListener('beforeunload', unload)
		return () => window.removeEventListener('beforeunload', unload)
	}, [dirty, done])
	useEffect(
		() => () => {
			if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
		},
		[]
	)

	const pick = (f: File | undefined) => {
		if (!f) return
		if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
		objectUrl.current = URL.createObjectURL(f)
		setCropSrc(objectUrl.current)
	}

	async function upload(png: Blob) {
		const n = nostrExtension()
		setCropSrc(null)
		if (!n) return setError('Saving needs a Nostr signer extension in this browser.')
		setUploading(true)
		try {
			set('avatarSha256', await avatarUpload(n, png))
		} catch (err) {
			setError(err instanceof SignError ? err.message : "The picture didn't upload.")
		} finally {
			setUploading(false)
		}
	}

	async function save() {
		setShown(true)
		if (Object.keys(errors).length > 0) return
		const n = nostrExtension()
		if (!n) return setError('Saving needs a Nostr signer extension in this browser.')
		setSaving(true)
		setError(null)
		try {
			if (agent) {
				await registryWrite(n, `/api/agents/${agent.slug}`, patchBody(initial, v, agent.revision))
				setDone(true)
				toast.success('Record saved')
				router.push(`/agents/${agent.slug}`)
			} else {
				const made = (await registryWrite(n, '/api/agents', createBody(v))) as {
					slug?: string
				} | null
				setDone(true)
				toast.success(`${v.name.trim()} created`)
				router.push(made?.slug ? `/agents/${made.slug}` : '/agents')
			}
			router.refresh()
		} catch (err) {
			setSaving(false)
			setError(err instanceof SignError ? err.message : "The record wasn't saved.")
		}
	}

	const err = (k: keyof FormValues) => (shown ? errors[k] : undefined)
	const dot = (k: keyof FormValues) => editing && changed.includes(k)
	const old = (k: keyof FormValues) => (dot(k) && initial[k].trim() ? initial[k] : null)
	const preview = avatarSrc(v.avatarSha256)
	const cancelHref = agent ? `/agents/${agent.slug}` : '/agents'

	return (
		<form
			className="space-y-4"
			onSubmit={(e) => {
				e.preventDefault()
				void save()
			}}
			noValidate
		>
			<nav
				aria-label="Breadcrumb"
				className="flex items-center gap-2 text-sm text-muted-foreground"
			>
				<Link href="/agents" className="hover:text-foreground">
					Agents
				</Link>
				<span aria-hidden>›</span>
				<span className="text-foreground">{agent ? agent.name : 'New agent'}</span>
				{agent && (
					<>
						<span aria-hidden>›</span>
						<span className="text-foreground">Edit record</span>
					</>
				)}
			</nav>
			<div className="flex flex-wrap items-center gap-3">
				<div className="mr-auto">
					<h1 className="text-[28px] leading-tight font-bold tracking-[-0.025em]">
						{agent ? `Edit ${agent.name}` : 'New agent'}
					</h1>
					<p className="text-muted-foreground">
						{agent
							? 'This record is the source of truth. Buzz Desktop gets the changes when you copy them over.'
							: 'Saved in this dashboard first. You copy it into Buzz Desktop or another platform after.'}
					</p>
				</div>
				<div className="flex w-full gap-2 sm:w-auto">
					<Button
						variant="ghost"
						className="h-11 flex-1 sm:h-9 sm:flex-none"
						render={<Link href={cancelHref} />}
					>
						Cancel
					</Button>
					<Button
						type="submit"
						className="h-11 flex-1 sm:h-9 sm:flex-none"
						disabled={saving || uploading}
					>
						<Check aria-hidden />
						{agent ? 'Save record' : 'Create agent'}
					</Button>
				</div>
			</div>
			{error && (
				<p
					role="alert"
					className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
				>
					{error}
				</p>
			)}

			<div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
				<div className="space-y-4">
					<Card className="gap-4 p-5">
						<h2 className="text-[15px] font-semibold">Identity</h2>
						<div className="flex flex-col items-start gap-4 rounded-xl border border-dashed p-4 sm:flex-row sm:items-center">
							<Face src={preview} name={v.name} className="size-24 rounded-3xl text-2xl" />
							<div className="min-w-0 flex-1">
								<p className="flex items-center gap-1.5 font-medium">
									Avatar {dot('avatarSha256') && <ChangedDot />}
								</p>
								<p className="text-xs text-muted-foreground">
									PNG, JPG or WebP, cropped to a square. Stored here at a stable link.
								</p>
								<div className="mt-2.5 flex flex-wrap gap-2">
									<input
										ref={file}
										type="file"
										accept="image/png,image/jpeg,image/webp"
										className="sr-only"
										tabIndex={-1}
										aria-label="Choose avatar file"
										onChange={(e) => {
											pick(e.target.files?.[0])
											e.target.value = ''
										}}
									/>
									<Button
										type="button"
										variant="outline"
										className="h-11 sm:h-8"
										disabled={uploading}
										onClick={() => file.current?.click()}
									>
										<Upload aria-hidden />
										{uploading ? 'Uploading…' : 'Upload'}
									</Button>
									<Button
										type="button"
										variant="outline"
										className="h-11 sm:h-8"
										disabled={!preview || uploading}
										onClick={() => preview && setCropSrc(preview)}
									>
										<Crop aria-hidden />
										Crop
									</Button>
									<Button
										type="button"
										variant="ghost"
										className="h-11 sm:h-8"
										disabled={!v.avatarSha256 || uploading}
										onClick={() => set('avatarSha256', '')}
									>
										<Trash2 aria-hidden />
										Remove
									</Button>
								</div>
							</div>
						</div>
						<div className="grid gap-4 sm:grid-cols-2">
							<Field
								label="Name"
								changed={dot('name')}
								error={err('name')}
								old={old('name')}
								hint={
									slugPreview(v.name)
										? `Shown in Buzz and the agent page link: /agents/${slugPreview(v.name)}`
										: undefined
								}
							>
								{(id, a) => (
									<Input
										id={id}
										{...a}
										className="h-11 sm:h-9"
										value={v.name}
										maxLength={LIMITS.name}
										onChange={(e) => set('name', e.target.value)}
									/>
								)}
							</Field>
							<Field
								label="Role"
								changed={dot('role')}
								error={err('role')}
								old={old('role')}
								hint="One line, under the name on cards"
							>
								{(id, a) => (
									<Input
										id={id}
										{...a}
										className="h-11 sm:h-9"
										value={v.role}
										maxLength={LIMITS.role}
										onChange={(e) => set('role', e.target.value)}
									/>
								)}
							</Field>
						</div>
						<Field
							label="About"
							changed={dot('about')}
							error={err('about')}
							old={old('about')}
							hint={`${v.about.length} / ${LIMITS.about} · copied into Buzz Desktop's About`}
						>
							{(id, a) => (
								<Textarea
									id={id}
									{...a}
									className="min-h-24"
									value={v.about}
									maxLength={LIMITS.about}
									onChange={(e) => set('about', e.target.value)}
								/>
							)}
						</Field>
						<Field
							label="Signature line"
							changed={dot('personaLine')}
							error={err('personaLine')}
							old={old('personaLine')}
							hint="Optional. Used at most once in five messages."
						>
							{(id, a) => (
								<Input
									id={id}
									{...a}
									className="h-11 sm:h-9"
									value={v.personaLine}
									maxLength={LIMITS.personaLine}
									onChange={(e) => set('personaLine', e.target.value)}
								/>
							)}
						</Field>
					</Card>

					<Card className="gap-4 p-5">
						<div className="flex items-baseline gap-2">
							<h2 className="text-[15px] font-semibold">Runtime</h2>
							<span className="text-xs text-muted-foreground">
								Optional · copied into Desktop&apos;s form
							</span>
						</div>
						<div className="grid gap-4 sm:grid-cols-2">
							<Field
								label="Model"
								changed={dot('defaultModel')}
								error={err('defaultModel')}
								old={old('defaultModel')}
							>
								{(id, a) => (
									<Input
										id={id}
										{...a}
										className="h-11 font-mono sm:h-9"
										value={v.defaultModel}
										maxLength={LIMITS.defaultModel}
										placeholder="sonnet"
										onChange={(e) => set('defaultModel', e.target.value)}
									/>
								)}
							</Field>
							<Field
								label="Runtime"
								changed={dot('runtime')}
								error={err('runtime')}
								old={old('runtime')}
							>
								{(id, a) => (
									<Input
										id={id}
										{...a}
										className="h-11 font-mono sm:h-9"
										value={v.runtime}
										maxLength={LIMITS.runtime}
										placeholder="goose"
										onChange={(e) => set('runtime', e.target.value)}
									/>
								)}
							</Field>
							<Field
								label="Home channel"
								changed={dot('homeChannelId')}
								error={err('homeChannelId')}
							>
								{(id, a) => (
									<Choice
										id={id}
										{...a}
										label="Home channel"
										value={v.homeChannelId}
										options={channels}
										prefix="#"
										onChange={(x) => set('homeChannelId', x)}
									/>
								)}
							</Field>
							<Field label="Project" changed={dot('projectId')}>
								{(id, a) => (
									<Choice
										id={id}
										{...a}
										label="Project"
										value={v.projectId}
										options={projects}
										onChange={(x) => set('projectId', x)}
									/>
								)}
							</Field>
						</div>
					</Card>

					<Card className="gap-3 p-5">
						<div className="flex items-center gap-2">
							<h2 className="mr-auto text-[15px] font-semibold">
								Instructions {dot('instructions') && <ChangedDot />}
							</h2>
						</div>
						<Field
							label="Instructions"
							hideLabel
							changed={false}
							error={err('instructions')}
							old={null}
						>
							{(id, a) => (
								<Textarea
									id={id}
									{...a}
									className="min-h-40 bg-[#0a0b0f] font-mono text-[12.5px] leading-relaxed"
									spellCheck={false}
									value={v.instructions}
									maxLength={LIMITS.instructions}
									onChange={(e) => set('instructions', e.target.value)}
								/>
							)}
						</Field>
						<p className="text-xs text-muted-foreground">
							{lineCount(v.instructions)} lines · kept here, never sent anywhere until you copy it.
							No secrets: no keys, tokens or passwords, they are included in every export.
						</p>
					</Card>
				</div>

				<div className="space-y-4">
					{agent && <PlatformsCard agent={agent} sync={sync} />}
					<Card className="gap-3 p-5">
						<h2 className="text-[15px] font-semibold">Preview</h2>
						<div className="flex items-center gap-3 rounded-xl border bg-background/60 p-3.5">
							<Face src={preview} name={v.name} className="size-10 rounded-[10px] text-sm" />
							<div className="min-w-0">
								<p className="truncate font-semibold">{v.name.trim() || 'Name'}</p>
								<p className="truncate text-xs text-muted-foreground">{v.role.trim() || 'Role'}</p>
							</div>
						</div>
						<p className="text-xs text-muted-foreground">
							How the card looks in Agents and on Overview.
						</p>
					</Card>
				</div>
			</div>

			{editing && changed.length > 0 && (
				<div
					className="sticky bottom-3 flex flex-wrap items-center gap-3 rounded-2xl border bg-popover px-4 py-3 shadow-xl"
					role="status"
				>
					<ChangedDot />
					<span className="font-medium">
						{changed.length} unsaved {changed.length === 1 ? 'change' : 'changes'}
					</span>
					<span className="text-muted-foreground">{changed.map((k) => LABELS[k]).join(', ')}</span>
					<Button
						type="button"
						variant="ghost"
						className="ml-auto h-11 sm:h-9"
						onClick={() => {
							setV(initial)
							setError(null)
						}}
					>
						Discard
					</Button>
					<Button type="submit" className="h-11 sm:h-9" disabled={saving || uploading}>
						Save record
					</Button>
				</div>
			)}
			<AvatarCropDialog src={cropSrc} onCancel={() => setCropSrc(null)} onCropped={upload} />
		</form>
	)
}

function ChangedDot() {
	return (
		<span className="inline-flex items-center">
			<span className="inline-block size-2 rounded-full bg-warning" aria-hidden />
			<span className="sr-only">changed</span>
		</span>
	)
}

function Face({ src, name, className }: { src: string | null; name: string; className: string }) {
	const initials = name
		.trim()
		.split(/\s+/)
		.map((w) => w[0])
		.join('')
		.slice(0, 2)
		.toUpperCase()
	return src ? (
		// biome-ignore lint/performance/noImgElement: the owner-only avatar route; next/image would proxy it.
		<img
			src={src}
			alt=""
			className={`shrink-0 bg-muted object-cover ring-1 ring-border ${className}`}
		/>
	) : (
		<span
			aria-hidden
			className={`flex shrink-0 items-center justify-center bg-muted font-medium ring-1 ring-border ${className}`}
		>
			{initials || '?'}
		</span>
	)
}

type FieldA11y = { 'aria-describedby': string; 'aria-invalid': boolean | undefined }

function Field({
	label,
	hideLabel,
	changed,
	error,
	old,
	hint,
	children,
}: {
	label: string
	hideLabel?: boolean
	changed: boolean
	error?: string | undefined
	old?: string | null
	hint?: string | undefined
	children: (id: string, a: FieldA11y) => ReactNode
}) {
	const id = useId()
	const help = `${id}-help`
	return (
		<div className="min-w-0">
			<label
				htmlFor={id}
				className={
					hideLabel
						? 'sr-only'
						: 'mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground'
				}
			>
				{label}
				{changed && <ChangedDot />}
			</label>
			{children(id, { 'aria-describedby': help, 'aria-invalid': error ? true : undefined })}
			<div id={help} className="mt-1.5 space-y-0.5 text-xs">
				{error && <p className="text-destructive">{error}</p>}
				{old && (
					<p className="truncate text-muted-foreground line-through" title={old}>
						{old}
					</p>
				)}
				{hint && !error && <p className="text-muted-foreground">{hint}</p>}
			</div>
		</div>
	)
}

function Choice({
	id,
	label,
	value,
	options,
	prefix = '',
	onChange,
	...a
}: {
	id: string
	label: string
	value: string
	options: Option[]
	prefix?: string
	onChange: (v: string) => void
} & FieldA11y) {
	const items = [
		{ value: NONE, label: 'None' },
		...options.map((o) => ({ value: o.value, label: `${prefix}${o.label}` })),
	]
	// A value the list no longer has (an archived project) still shows, so a save keeps it.
	const known = items.some((i) => i.value === value)
	const all = value && !known ? [...items, { value, label: value }] : items
	return (
		<Select
			items={all}
			value={value || NONE}
			onValueChange={(x) => onChange(!x || x === NONE ? '' : x)}
		>
			<SelectTrigger id={id} aria-label={label} className="h-11! w-full sm:h-9!" {...a}>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{all.map((i) => (
					<SelectItem key={i.value} value={i.value} className="min-h-11 sm:min-h-0">
						{i.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	)
}

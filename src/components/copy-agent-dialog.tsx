'use client'

import { Check, ClipboardCopy, Copy, Download, Info, KeyRound } from 'lucide-react'
import { useState } from 'react'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { avatarFileName, type CopyRow, copyAllText, desktopRows, lineCount } from '@/lib/agent-copy'
import { type AgentView, exportJson, exportMarkdown } from '@/lib/agent-export'
import { canCopyImage, copyImage, copyText, downloadText } from '@/lib/clipboard'

// DESIGN.md → Agents registry (#217): "Copy to…". The dashboard can't create
// an agent on Buzz (only Desktop makes and holds its key), so this hands the
// record over: per-field copy for Desktop's form, and a JSON or Markdown
// export for any other platform. Copying never changes anything on Buzz.

type Format = 'json' | 'md'

export function CopyAgentDialog({
	agent,
	open,
	onOpenChange,
	initialTab = 'desktop',
}: {
	agent: AgentView
	open: boolean
	onOpenChange: (open: boolean) => void
	initialTab?: 'desktop' | 'other'
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[92dvh] gap-4 overflow-y-auto max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none sm:max-w-[620px]">
				{open && <Body agent={agent} initialTab={initialTab} onDone={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function Body({
	agent,
	initialTab,
	onDone,
}: {
	agent: AgentView
	initialTab: 'desktop' | 'other'
	onDone: () => void
}) {
	const [tab, setTab] = useState<'desktop' | 'other'>(initialTab)
	const [format, setFormat] = useState<Format>('json')
	const rows = desktopRows(agent)
	const exported = format === 'json' ? exportJson(agent) : exportMarkdown(agent)
	const fileName = `${agent.slug}.${format}`

	return (
		<>
			<DialogHeader>
				<DialogTitle className="text-lg">Copy {agent.name} to another platform</DialogTitle>
				<DialogDescription>
					The dashboard can&apos;t create agents on Buzz: only Buzz Desktop makes and holds an
					agent&apos;s key.
				</DialogDescription>
			</DialogHeader>
			<Tabs value={tab} onValueChange={(v) => setTab(v as 'desktop' | 'other')} className="gap-4">
				<TabsList className="h-9 w-full">
					<TabsTrigger value="desktop">Buzz Desktop</TabsTrigger>
					<TabsTrigger value="other">Other platforms</TabsTrigger>
				</TabsList>
				<TabsContent value="desktop" className="space-y-4">
					<DesktopSteps />
					<div className="divide-y rounded-xl border">
						<AvatarRow agent={agent} />
						{rows.map((r) => (
							<FieldRow key={r.key} row={r} />
						))}
					</div>
				</TabsContent>
				<TabsContent value="other" className="space-y-3">
					<div className="flex flex-wrap items-center gap-3">
						<ToggleGroup
							variant="outline"
							aria-label="Export format"
							spacing={0}
							value={[format]}
							onValueChange={(v) => v[0] && setFormat(v[0] as Format)}
						>
							<ToggleGroupItem value="json" className="h-9 px-3">
								JSON
							</ToggleGroupItem>
							<ToggleGroupItem value="md" className="h-9 px-3">
								Markdown
							</ToggleGroupItem>
						</ToggleGroup>
						<span className="text-xs text-muted-foreground">
							For any platform with an agent or bot profile
						</span>
					</div>
					<textarea
						readOnly
						spellCheck={false}
						aria-label={`${fileName} preview`}
						value={exported}
						className="h-64 w-full resize-none rounded-xl border bg-[#0a0b0f] p-3 font-mono text-[12.5px] leading-relaxed focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
					/>
					<p className="flex items-start gap-1.5 text-xs text-muted-foreground">
						<Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
						The avatar is a stable link served by this dashboard (owner sign-in). No keys or
						credentials are ever in the export. Instructions are included, so keep secrets out of
						them.
					</p>
				</TabsContent>
			</Tabs>
			<p className="flex items-start gap-1.5 text-xs text-muted-foreground">
				<KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
				Copying never changes anything on Buzz. {agent.name}&apos;s profile is signed by its own key
				in Desktop.
			</p>
			<DialogFooter>
				{tab === 'desktop' ? (
					<Button
						type="button"
						variant="outline"
						className="h-11 sm:h-8"
						onClick={async () =>
							(await copyText(copyAllText(rows)))
								? toast.success('All fields copied')
								: toast.error("The browser wouldn't copy. Copy each field instead.")
						}
					>
						<ClipboardCopy aria-hidden />
						Copy all
					</Button>
				) : (
					<>
						<Button
							type="button"
							variant="outline"
							className="h-11 sm:h-8"
							onClick={() => {
								downloadText(
									fileName,
									exported,
									format === 'json' ? 'application/json' : 'text/markdown'
								)
								toast.success(`${fileName} downloaded`)
							}}
						>
							<Download aria-hidden />
							Download .{format}
						</Button>
						<Button
							type="button"
							variant="outline"
							className="h-11 sm:h-8"
							onClick={async () =>
								(await copyText(exported))
									? toast.success(format === 'json' ? 'JSON copied' : 'Markdown copied')
									: toast.error("The browser wouldn't copy. Use Download instead.")
							}
						>
							<Copy aria-hidden />
							Copy
						</Button>
					</>
				)}
				<Button type="button" className="h-11 sm:h-8" onClick={onDone}>
					Done
				</Button>
			</DialogFooter>
		</>
	)
}

function DesktopSteps() {
	const path = ['Buzz Desktop', 'Agents', 'New agent']
	return (
		<ol className="list-decimal space-y-2 pl-5 text-sm marker:text-muted-foreground">
			<li>
				<span className="inline-flex flex-wrap items-center gap-1">
					Open
					{path.map((p, i) => (
						<span key={p} className="inline-flex items-center gap-1">
							{i > 0 && (
								<span aria-hidden className="text-muted-foreground">
									›
								</span>
							)}
							<span className="rounded-md bg-chip px-1.5 py-0.5 text-xs font-medium">{p}</span>
						</span>
					))}
				</span>
			</li>
			<li>Paste each field below, and pick the avatar file.</li>
			<li>
				Create it, then come back and <b>Link</b> it so the dashboard can watch for drift.
			</li>
		</ol>
	)
}

/** One field: label, value (one line), and a copy button that turns into a green check. */
function FieldRow({ row }: { row: CopyRow }) {
	const [done, setDone] = useState(false)
	return (
		<div className="flex items-center gap-3 px-3 py-2.5">
			<span className="w-24 shrink-0 text-xs text-muted-foreground">{row.label}</span>
			<span
				className={`min-w-0 flex-1 truncate text-sm ${row.key === 'model' || row.key === 'instructions' ? 'font-mono text-xs' : ''}`}
				title={row.value}
			>
				{row.multiline ? row.value.split('\n')[0] : row.value}
				{row.multiline && (
					<span className="ml-2 font-sans text-muted-foreground">{lineCount(row.value)} lines</span>
				)}
			</span>
			<CopyIcon
				done={done}
				label={`Copy ${row.label}`}
				onClick={async () => {
					if (await copyText(row.value)) {
						setDone(true)
						toast.success(`${row.label} copied`)
						setTimeout(() => setDone(false), 1500)
					} else {
						toast.error("The browser wouldn't copy. Select the text and copy it by hand.")
					}
				}}
			/>
		</div>
	)
}

function AvatarRow({ agent }: { agent: AgentView }) {
	const [done, setDone] = useState(false)
	const src = agent.avatarPath
	return (
		<div className="flex items-center gap-3 px-3 py-2.5">
			<span className="w-24 shrink-0 text-xs text-muted-foreground">Avatar</span>
			{src ? (
				<>
					{/* biome-ignore lint/performance/noImgElement: the owner-only avatar route; next/image would proxy it. */}
					<img
						src={src}
						alt=""
						className="size-9 shrink-0 rounded-[9px] bg-muted ring-1 ring-border"
					/>
					<span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
						{avatarFileName(agent)} · 512 × 512
					</span>
					<Button
						variant="outline"
						size="sm"
						className="h-11 sm:h-8"
						render={<a href={src} download={avatarFileName(agent)} />}
					>
						<Download aria-hidden />
						PNG
					</Button>
					<CopyIcon
						done={done}
						label="Copy image"
						onClick={async () => {
							if (!canCopyImage()) {
								toast.info("This browser can't copy images. Use Download PNG.")
							} else if (await copyImage(src)) {
								setDone(true)
								toast.success('Avatar image copied')
								setTimeout(() => setDone(false), 1500)
							} else {
								toast.error("The image wasn't copied. Use Download PNG.")
							}
						}}
					/>
				</>
			) : (
				<span className="flex-1 text-sm text-muted-foreground">
					No avatar yet. Add one in Edit record.
				</span>
			)}
		</div>
	)
}

function CopyIcon({ done, label, onClick }: { done: boolean; label: string; onClick: () => void }) {
	return (
		<Button
			type="button"
			variant="outline"
			size="icon"
			className={`size-11 shrink-0 sm:size-8 ${done ? 'border-success/40 text-success' : ''}`}
			aria-label={done ? `${label}: copied` : label}
			onClick={onClick}
		>
			{done ? <Check aria-hidden /> : <Copy aria-hidden />}
		</Button>
	)
}

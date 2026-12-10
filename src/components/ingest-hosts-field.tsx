'use client'

import { cn } from 'cn'
import { X } from 'lucide-react'
import { useState } from 'react'
import { hostError, MAX_LINK_HOSTS } from '@/lib/event-ingest'

// The link-host chip and the chip editor (#199), shared by the Event ingest
// card and the Connect an agent dialog (#208).

export function HostChip({ host, onRemove }: { host: string; onRemove?: () => void }) {
	return (
		<span className="inline-flex items-center gap-1 rounded-md border bg-muted px-2 py-0.5 font-mono text-xs">
			{host}
			{onRemove && (
				<button
					type="button"
					onClick={onRemove}
					aria-label={`Remove ${host}`}
					className="-mr-0.5 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
				>
					<X className="size-3" aria-hidden />
				</button>
			)}
		</span>
	)
}

/** Chips plus an input: Enter or comma adds a host; a pasted URL is caught inline. */
export function HostsField({
	hosts,
	onChange,
	label,
	hint,
}: {
	hosts: string[]
	onChange: (hosts: string[]) => void
	label: string
	hint: string
}) {
	const [draft, setDraft] = useState('')
	const [error, setError] = useState<string | null>(null)
	const id = `hosts-${label.replace(/\W+/g, '-').toLowerCase()}`

	const add = () => {
		const v = draft.trim().toLowerCase()
		if (!v) return
		const why = hostError(v)
		if (why) return setError(why)
		if (hosts.length >= MAX_LINK_HOSTS) {
			return setError(`At most ${MAX_LINK_HOSTS} hosts.`)
		}
		if (!hosts.includes(v)) onChange([...hosts, v])
		setDraft('')
		setError(null)
	}

	return (
		<div className="space-y-1.5">
			<label htmlFor={id} className="text-sm font-medium">
				{label}
			</label>
			<div
				className={cn(
					'flex flex-wrap items-center gap-1.5 rounded-md border bg-background p-1.5 dark:bg-input/30',
					error && 'border-destructive'
				)}
			>
				{hosts.map((h) => (
					<HostChip key={h} host={h} onRemove={() => onChange(hosts.filter((x) => x !== h))} />
				))}
				<input
					id={id}
					value={draft}
					placeholder="Add a host…"
					aria-invalid={error !== null}
					aria-describedby={`${id}-hint`}
					onChange={(e) => {
						setDraft(e.target.value)
						setError(null)
					}}
					onKeyDown={(e) => {
						if (e.key === 'Enter' || e.key === ',') {
							e.preventDefault()
							add()
						} else if (e.key === 'Backspace' && !draft && hosts.length) {
							onChange(hosts.slice(0, -1))
						}
					}}
					onBlur={add}
					className="min-w-40 flex-1 bg-transparent px-1.5 py-1 font-mono text-[13px] outline-none max-md:h-9"
				/>
			</div>
			<p id={`${id}-hint`} className="text-xs text-muted-foreground">
				{hint}
			</p>
			{error && (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			)}
		</div>
	)
}

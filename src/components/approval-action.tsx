'use client'

import { Check, Hand, MessageSquare, Play, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

// One Approvals action button (#178). Some ask for a comment first: required
// for an answer or a rejection, optional for a deploy approval. Posts to the
// single action route; the server owns what an action may do.

const ICONS = { check: Check, hand: Hand, message: MessageSquare, play: Play, x: X }

export type ApprovalActionProps = {
	label: string
	icon: keyof typeof ICONS
	variant?: 'default' | 'outline' | 'destructive'
	/** The JSON action body, without the comment. */
	action: Record<string, unknown>
	/** "required" or "optional" asks for a comment first; omitted skips it. */
	comment?: 'required' | 'optional'
	/** The key the comment is sent under. */
	commentKey?: string
	/** A line shown in the Confirm step, saying what the action covers. */
	note?: string
}

export function ApprovalAction({
	label,
	icon,
	variant = 'outline',
	action,
	comment,
	commentKey = 'comment',
	note,
}: ApprovalActionProps) {
	const router = useRouter()
	const [open, setOpen] = useState(false)
	const [text, setText] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const Icon = ICONS[icon]
	const needsText = comment === 'required'

	async function submit() {
		setBusy(true)
		setError(null)
		const res = await fetch('/api/approvals/action', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(comment ? { ...action, [commentKey]: text.trim() } : action),
		})
		if (res.ok) {
			setOpen(false)
			setText('')
			router.refresh()
		} else {
			setError(
				((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Failed'
			)
		}
		setBusy(false)
	}

	return (
		<div className="flex flex-col items-end gap-2">
			<Button
				variant={variant}
				size="sm"
				disabled={busy}
				aria-expanded={comment ? open : undefined}
				onClick={() => (comment && !open ? setOpen(true) : comment ? setOpen(false) : submit())}
			>
				<Icon aria-hidden />
				{label}
			</Button>
			{open && (
				<div className="w-72 space-y-2">
					{note && <p className="text-xs text-muted-foreground">{note}</p>}
					<Textarea
						value={text}
						onChange={(e) => setText(e.target.value)}
						maxLength={4000}
						placeholder={needsText ? 'Comment (required)' : 'Comment (optional)'}
						aria-label={`${label} comment`}
					/>
					<Button
						size="sm"
						variant={variant}
						disabled={busy || (needsText && !text.trim())}
						onClick={submit}
					>
						Confirm {label.toLowerCase()}
					</Button>
				</div>
			)}
			{error && (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			)}
		</div>
	)
}

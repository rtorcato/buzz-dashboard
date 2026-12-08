'use client'

import { GitBranch, Unplug } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'

// The Approvals "Acting as" chip (#178): who the actions will run as, and a
// way to disconnect. Connecting is a plain link, so the OAuth redirect works
// without script.
export function GitHubConnection({ login }: { login: string }) {
	const router = useRouter()
	const [busy, setBusy] = useState(false)
	return (
		<div className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm">
			<GitBranch className="size-4 text-muted-foreground" aria-hidden />
			<span>
				Acting as <span className="font-semibold">{login}</span>
			</span>
			<span className="size-2 rounded-full bg-success" role="img" aria-label="Connected" />
			<Button
				variant="ghost"
				size="sm"
				disabled={busy}
				onClick={async () => {
					setBusy(true)
					await fetch('/api/github/disconnect', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: '{}',
					})
					router.refresh()
					setBusy(false)
				}}
			>
				<Unplug aria-hidden />
				Disconnect
			</Button>
		</div>
	)
}

import 'server-only'

import { CONTEXT_COMMENTS, type ItemRef, MAX_DIFF_CHARS, redactTokens } from './ai-config'
import { repoAllowed } from './approval-actions'
import { envList } from './github'

// Your AI (#246): the context for a question, built here from an item
// reference. The browser never supplies the text; `canSeeDiffs` is the AI's
// stored flag, read by the caller.

const MAX_FIELD = 12_000

const clip = (s: string | null | undefined, n = MAX_FIELD) => redactTokens((s ?? '').slice(0, n))

async function gh(path: string, accept: string): Promise<Response> {
	const token = process.env['GITHUB_TOKEN']
	if (!token) throw new Error('no token')
	return fetch(`https://api.github.com${path}`, {
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: accept,
			'User-Agent': 'buzz-dashboard',
		},
		cache: 'no-store',
		redirect: 'error',
		signal: AbortSignal.timeout(15_000),
	})
}

export type BuiltContext = { text: string; hasDiff: boolean } | null

/** Title, labels, body and the last comments, plus the diff when allowed. Null if it can't be read. */
export async function buildContext(ref: ItemRef, canSeeDiffs: boolean): Promise<BuiltContext> {
	if (ref.kind === 'release') return null
	if (!repoAllowed(ref.repo, envList('GITHUB_OWNERS'))) return null
	try {
		const base = `/repos/${ref.repo}`
		const [issue, comments] = await Promise.all([
			gh(`${base}/issues/${ref.number}`, 'application/vnd.github+json'),
			gh(`${base}/issues/${ref.number}/comments?per_page=100`, 'application/vnd.github+json'),
		])
		if (!issue.ok) return null
		const i = (await issue.json()) as {
			title?: string
			body?: string | null
			state?: string
			labels?: ({ name?: string } | string)[]
			pull_request?: unknown
		}
		const list = comments.ok
			? ((await comments.json()) as { user?: { login?: string }; body?: string }[])
			: []
		const labels = (i.labels ?? [])
			.map((l) => (typeof l === 'string' ? l : (l.name ?? '')))
			.join(', ')
		const parts = [
			`${ref.repo}#${ref.number} (${i.pull_request ? 'pull request' : 'issue'}, ${i.state ?? 'unknown'})`,
			`Title: ${clip(i.title, 500)}`,
			`Labels: ${clip(labels, 500)}`,
			`Body:\n${clip(i.body)}`,
			...list
				.slice(-CONTEXT_COMMENTS)
				.map((c) => `Comment by ${clip(c.user?.login, 60)}:\n${clip(c.body, 4000)}`),
		]
		let hasDiff = false
		if (canSeeDiffs && i.pull_request) {
			const d = await gh(`${base}/pulls/${ref.number}`, 'application/vnd.github.diff')
			if (d.ok) {
				hasDiff = true
				parts.push(`Diff (capped):\n${clip(await d.text(), MAX_DIFF_CHARS)}`)
			}
		}
		return { text: parts.join('\n\n'), hasDiff }
	} catch (err) {
		console.warn('AI context failed:', err instanceof Error ? err.name : 'error')
		return null
	}
}

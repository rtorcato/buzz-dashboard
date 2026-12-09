import 'server-only'

import { connection } from 'next/server'
import { cache } from 'react'
import { envList, graphql, headerAgent, secs } from './github'
import { loadReleases, type WaitingRun } from './releases'

// The Approvals reader (#178, DESIGN.md → Approvals): what is waiting on the
// owner. Read-only for now: issues carrying ai-suggested, ai-blocked or
// holding, release runs waiting on an environment approval, and open Version
// Packages PRs. Uses the same read-only GITHUB_TOKEN as github.ts.

export const APPROVAL_LABELS = ['ai-suggested', 'ai-blocked', 'holding'] as const

export type ApprovalKind = 'suggested' | 'blocked' | 'holding'

export type ApprovalIssue = {
	repo: string
	number: number
	title: string
	url: string
	labels: string[]
	kind: ApprovalKind
	/** Severity label (bug-p1 … fix-p3) or null. */
	severity: string | null
	/** Agent named by the body header, or null. */
	filedBy: string | null
	/** Unix seconds. */
	createdAt: number
}

export type VersionPr = {
	repo: string
	number: number
	url: string
	/** Unix seconds. */
	createdAt: number
	bump: 'major' | 'minor' | 'patch'
	/** Packages the PR versions, from its changelog headings. */
	packages: string[]
	/** Combined status of the PR head: SUCCESS, FAILURE, PENDING or null. */
	checks: string | null
}

export type DeployEnvironment = { id: number; name: string }

export type WaitingDeploy = WaitingRun & {
	repo: string
	/** The environments the run waits on; empty when they couldn't be read. */
	environments: DeployEnvironment[]
}

/** The environments a waiting run is held on, so the page can name them. */
async function pendingEnvironments(token: string, repo: string, runId: number) {
	if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return []
	try {
		const res = await fetch(
			`https://api.github.com/repos/${repo}/actions/runs/${runId}/pending_deployments`,
			{
				headers: {
					Authorization: `Bearer ${token}`,
					Accept: 'application/vnd.github+json',
					'User-Agent': 'buzz-dashboard',
				},
				cache: 'no-store',
				signal: AbortSignal.timeout(10_000),
			}
		)
		if (!res.ok) return []
		const json = (await res.json()) as { environment?: { id?: number; name?: string } }[]
		return json.flatMap((p): DeployEnvironment[] =>
			typeof p.environment?.id === 'number' && p.environment.name
				? [{ id: p.environment.id, name: p.environment.name }]
				: []
		)
	} catch {
		return []
	}
}

// Pickup order from the hive rules: bug-p1, fix-p1, bug-p2, fix-p2, bug-p3, fix-p3.
const SEVERITY_ORDER = ['bug-p1', 'fix-p1', 'bug-p2', 'fix-p2', 'bug-p3', 'fix-p3']

export const severityOf = (labels: string[]): string | null =>
	SEVERITY_ORDER.find((s) => labels.includes(s)) ?? null

export const severityRank = (severity: string | null): number => {
	const i = severity ? SEVERITY_ORDER.indexOf(severity) : -1
	return i === -1 ? SEVERITY_ORDER.length : i
}

/** A blocked issue needs a human most; a hold is the owner's own parking. */
export function kindOf(labels: string[]): ApprovalKind | null {
	if (labels.includes('ai-blocked')) return 'blocked'
	if (labels.includes('holding')) return 'holding'
	if (labels.includes('ai-suggested')) return 'suggested'
	return null
}

/** Severity first, then oldest first. */
export const sortIssues = (issues: ApprovalIssue[]): ApprovalIssue[] =>
	issues.toSorted(
		(a, b) => severityRank(a.severity) - severityRank(b.severity) || a.createdAt - b.createdAt
	)

/** The bump of a Version Packages PR from its Changesets body headings. */
export function bumpOfBody(body: string | null | undefined): VersionPr['bump'] {
	const text = body ?? ''
	if (/^#{2,4}\s*Major Changes/im.test(text)) return 'major'
	if (/^#{2,4}\s*Minor Changes/im.test(text)) return 'minor'
	return 'patch'
}

/** Package names from the "## name@1.2.3" headings Changesets writes. */
export function packagesOfBody(body: string | null | undefined): string[] {
	return [...(body ?? '').matchAll(/^#{1,3}\s+(@?[\w./-]+)@\d[^\s]*\s*$/gm)].flatMap((m) =>
		m[1] ? [m[1]] : []
	)
}

type RawIssue = {
	number: number
	title: string
	url: string
	body: string | null
	createdAt: string
	author: { login: string } | null
	repository: { nameWithOwner: string }
	labels: { nodes: { name: string }[] } | null
}
type RawPr = RawIssue & {
	commits: {
		nodes: ({ commit: { statusCheckRollup: { state: string } | null } } | null)[]
	}
}

const ISSUE_FIELDS = `number title url body createdAt author { login }
  repository { nameWithOwner } labels(first: 20) { nodes { name } }`
const QUERY = `query($issues: String!, $prs: String!) {
  issues: search(type: ISSUE, query: $issues, first: 100) { nodes { ... on Issue { ${ISSUE_FIELDS} } } }
  prs: search(type: ISSUE, query: $prs, first: 30) { nodes { ... on PullRequest { ${ISSUE_FIELDS}
    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } }
}`

const users = (owners: string[]) => owners.map((o) => `user:${o}`).join(' ')

export function toIssue(raw: RawIssue): ApprovalIssue | null {
	const labels = raw.labels?.nodes.map((l) => l.name) ?? []
	const kind = kindOf(labels)
	if (!kind) return null
	// Only trusted authors' headers name an agent; the issue's own filer is
	// the bot, so the body header is the only attribution available.
	const trusted = envList('GITHUB_TRUSTED_AUTHORS').includes(raw.author?.login ?? '')
	return {
		repo: raw.repository.nameWithOwner,
		number: raw.number,
		title: raw.title,
		url: raw.url,
		labels,
		kind,
		severity: severityOf(labels),
		filedBy: trusted ? headerAgent(raw.body) : null,
		createdAt: secs(raw.createdAt),
	}
}

export function toVersionPr(raw: RawPr): VersionPr {
	return {
		repo: raw.repository.nameWithOwner,
		number: raw.number,
		url: raw.url,
		createdAt: secs(raw.createdAt),
		bump: bumpOfBody(raw.body),
		packages: packagesOfBody(raw.body),
		checks: raw.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null,
	}
}

export type Approvals = {
	issues: ApprovalIssue[]
	deploys: WaitingDeploy[]
	versionPrs: VersionPr[]
	/** Why the deploys read is missing, when it failed. */
	deploysError: string | null
}

export type ApprovalsResult = { approvals: Approvals } | { approvals: null; error: string }

export async function getApprovals(token: string): Promise<Approvals> {
	const owners = envList('GITHUB_OWNERS')
	if (!owners.length) throw new Error('GITHUB_OWNERS is not set')
	const data = await graphql<{
		issues: { nodes: (RawIssue | null)[] }
		prs: { nodes: (RawPr | null)[] }
	}>(token, QUERY, {
		issues: `is:issue is:open label:${APPROVAL_LABELS.join(',')} ${users(owners)}`,
		prs: `is:pr is:open in:title "Version Packages" ${users(owners)}`,
	})
	const issues = data.issues.nodes.flatMap((n) => {
		const i = n ? toIssue(n) : null
		return i ? [i] : []
	})
	const versionPrs = data.prs.nodes
		.flatMap((n) => (n && /version packages/i.test(n.title) ? [toVersionPr(n)] : []))
		.sort((a, b) => a.createdAt - b.createdAt)
	// Waiting deployments ride on the Releases read, which already has them.
	const rel = await loadReleases()
	const waiting = rel.releases
		? rel.releases.repos.flatMap((r) => r.waiting.map((w) => ({ ...w, repo: r.repo })))
		: []
	const deploys = await Promise.all(
		waiting.map(
			async (w): Promise<WaitingDeploy> => ({
				...w,
				environments: await pendingEnvironments(token, w.repo, w.id),
			})
		)
	)
	return {
		issues: sortIssues(issues),
		deploys: deploys.sort((a, b) => a.createdAt - b.createdAt),
		versionPrs,
		deploysError: rel.releases ? null : rel.error,
	}
}

export const loadApprovals = cache(async (): Promise<ApprovalsResult> => {
	await connection()
	const token = process.env['GITHUB_TOKEN']
	if (!token) return { approvals: null, error: 'GITHUB_TOKEN is not set' }
	try {
		return { approvals: await getApprovals(token) }
	} catch (err) {
		return { approvals: null, error: err instanceof Error ? err.message : 'error' }
	}
})

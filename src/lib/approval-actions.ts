import 'server-only'

import { z } from 'zod'

// The Approvals actions (#178). Every action is one of the cases below, each
// a fixed sequence of GitHub REST calls made with the owner's own OAuth token.
// There is no generic proxy: a call outside this allowlist cannot be built, so
// the connection can never merge, close a milestone or change a setting.

// Neither segment may be only dots, so a path can't climb out of /repos/<o>/<r>.
const REPO = /^(?!\.+\/)(?!.*\/\.+$)[\w.-]+\/[\w.-]+$/
const COMMENT_MAX = 4000

const target = {
	repo: z.string().regex(REPO),
	number: z.number().int().positive(),
}
const text = z.string().trim().min(1).max(COMMENT_MAX)

export const ActionSchema = z.discriminatedUnion('type', [
	z.object({ type: z.literal('approve-issue'), ...target }),
	z.object({ type: z.literal('hold-issue'), ...target }),
	z.object({ type: z.literal('dismiss-issue'), ...target }),
	z.object({ type: z.literal('release-hold'), ...target }),
	z.object({ type: z.literal('answer-issue'), ...target, comment: text }),
	z.object({
		type: z.literal('review-deploy'),
		repo: target.repo,
		runId: z.number().int().positive(),
		/** The environments the page showed; only these are reviewed. */
		environmentIds: z.array(z.number().int().positive()).min(1).max(20),
		approve: z.boolean(),
		comment: z.string().trim().max(COMMENT_MAX),
	}),
	z.object({ type: z.literal('release-go'), ...target, go: z.boolean() }),
])
export type Action = z.infer<typeof ActionSchema>

/** A label change: the comment goes first, then the label (hive rules). */
type LabelPlan = {
	require: string
	comment: string
	add?: string
	remove?: string
}

const SRC = 'from the Hive dashboard'
const LABEL_PLANS: Partial<Record<Action['type'], LabelPlan>> = {
	'approve-issue': {
		require: 'ai-suggested',
		comment: `Approved ${SRC}. Adding \`ai-ready\`: the owner approved, so a coder can pick it up.`,
		add: 'ai-ready',
	},
	'hold-issue': {
		require: 'ai-suggested',
		comment: `Held ${SRC}. Adding \`holding\`: waiting on the owner, nobody works it.`,
		add: 'holding',
	},
	'dismiss-issue': {
		require: 'ai-suggested',
		comment: `Dismissed ${SRC}. Removing \`ai-suggested\`: out of the review queue, not approved.`,
		remove: 'ai-suggested',
	},
	'release-hold': {
		require: 'holding',
		comment: `Hold released ${SRC}. Removing \`holding\`.`,
		remove: 'holding',
	},
}

export class ActionError extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message)
	}
}

/** `owner/repo` must belong to a watched owner. */
export function repoAllowed(repo: string, owners: string[]): boolean {
	const owner = repo.split('/')[0]?.toLowerCase()
	return REPO.test(repo) && owners.some((o) => o.toLowerCase() === owner)
}

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>

/** The one place a request leaves for GitHub: a fixed host, the owner's token. */
export function githubCaller(token: string): Call {
	return async (method, path, body) => {
		const res = await fetch(`https://api.github.com${path}`, {
			method,
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: 'application/vnd.github+json',
				'User-Agent': 'buzz-dashboard',
				...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
			cache: 'no-store',
			signal: AbortSignal.timeout(15_000),
		})
		if (!res.ok) throw new ActionError(`GitHub said HTTP ${res.status}`, 502)
		return res.status === 204 ? null : res.json()
	}
}

const enc = encodeURIComponent

/** Author associations trusted to open a Version Packages PR. */
const MAINTAINERS = ['OWNER', 'MEMBER', 'COLLABORATOR']

/** The changesets action opens its Version Packages PR from this branch prefix. */
const RELEASE_BRANCH_PREFIX = 'changeset-release/'

async function labelChange(call: Call, repo: string, n: number, plan: LabelPlan) {
	const issue = (await call('GET', `/repos/${repo}/issues/${n}`)) as {
		labels?: ({ name: string } | string)[]
		pull_request?: unknown
	}
	if (issue.pull_request) throw new ActionError('That is a PR, not an issue', 400)
	const names = (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name))
	// A stale page must not act on an issue someone else already moved.
	if (!names.includes(plan.require)) {
		throw new ActionError(`The issue no longer has ${plan.require}; refresh`, 409)
	}
	await call('POST', `/repos/${repo}/issues/${n}/comments`, { body: plan.comment })
	if (plan.add) await call('POST', `/repos/${repo}/issues/${n}/labels`, { labels: [plan.add] })
	if (plan.remove) await call('DELETE', `/repos/${repo}/issues/${n}/labels/${enc(plan.remove)}`)
}

/** Runs one validated action as the owner. Throws ActionError on a refusal. */
export async function runAction(action: Action, call: Call, owners: string[]): Promise<void> {
	if (!repoAllowed(action.repo, owners)) throw new ActionError('That repo is not watched', 403)
	const plan = LABEL_PLANS[action.type]
	if (plan && 'number' in action) return labelChange(call, action.repo, action.number, plan)

	if (action.type === 'answer-issue') {
		// A comment only: no label moves. Like the label actions, it acts only
		// on an issue that is still blocked, never on a PR.
		const issue = (await call('GET', `/repos/${action.repo}/issues/${action.number}`)) as {
			labels?: ({ name: string } | string)[]
			pull_request?: unknown
		}
		if (issue.pull_request) throw new ActionError('That is a PR, not an issue', 400)
		const names = (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name))
		if (!names.includes('ai-blocked')) {
			throw new ActionError('The issue no longer has ai-blocked; refresh', 409)
		}
		await call('POST', `/repos/${action.repo}/issues/${action.number}/comments`, {
			body: action.comment,
		})
		return
	}
	if (action.type === 'review-deploy') {
		if (!action.approve && !action.comment) {
			throw new ActionError('A rejection needs a comment', 400)
		}
		const pending = (await call(
			'GET',
			`/repos/${action.repo}/actions/runs/${action.runId}/pending_deployments`
		)) as { environment: { id: number }; current_user_can_approve: boolean }[]
		const approvable = new Set(
			pending.filter((p) => p.current_user_can_approve).map((p) => p.environment.id)
		)
		// Review exactly what the page showed: a stale page or an environment
		// added since must not be approved behind the owner's back.
		const envs = [...new Set(action.environmentIds)]
		if (!envs.every((id) => approvable.has(id))) {
			throw new ActionError('The waiting environments changed; refresh', 409)
		}
		await call('POST', `/repos/${action.repo}/actions/runs/${action.runId}/pending_deployments`, {
			environment_ids: envs,
			state: action.approve ? 'approved' : 'rejected',
			comment: action.comment || `Approved ${SRC}.`,
		})
		return
	}
	// release-go: a comment on an open Version Packages PR, nothing else. The
	// title alone is not enough: the PR must come from a bot (the changesets
	// action) or a maintainer, and from a changeset-release/* head branch, so
	// anyone can't open a look-alike.
	if (action.type !== 'release-go') throw new ActionError('Unknown action', 400)
	const pr = (await call('GET', `/repos/${action.repo}/pulls/${action.number}`)) as {
		title: string
		state: string
		author_association?: string
		user?: { type?: string } | null
		head?: { ref?: string } | null
	}
	if (pr.state !== 'open' || !/version packages/i.test(pr.title)) {
		throw new ActionError('That is not an open Version Packages PR', 400)
	}
	const trusted = pr.user?.type === 'Bot' || MAINTAINERS.includes(pr.author_association ?? '')
	if (!trusted) throw new ActionError('That PR is not from a bot or a maintainer', 400)
	// Extra defence: only the changesets action's own branch qualifies, so a
	// maintainer's look-alike PR from another branch cannot be given a go.
	if (!pr.head?.ref?.startsWith(RELEASE_BRANCH_PREFIX)) {
		throw new ActionError(`That PR is not from a ${RELEASE_BRANCH_PREFIX}* branch`, 400)
	}
	await call('POST', `/repos/${action.repo}/issues/${action.number}/comments`, {
		body: action.go
			? `Go for release. The owner approved this major ${SRC}.`
			: `No-go. The owner declined this release ${SRC}.`,
	})
}

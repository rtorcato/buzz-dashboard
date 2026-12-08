import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { ActionError, ActionSchema, repoAllowed, runAction } = await import('./approval-actions')

const OWNERS = ['acme']
type Rec = [string, string, unknown?]
function fake(responses: Record<string, unknown> = {}) {
	const calls: Rec[] = []
	const call = async (method: string, path: string, body?: unknown) => {
		calls.push([method, path, body])
		return responses[`${method} ${path}`] ?? null
	}
	return { calls, call }
}
const issue = (...labels: string[]) => ({ labels: labels.map((name) => ({ name })) })

describe('approval actions', () => {
	it('rejects anything outside the allowlist', () => {
		expect(ActionSchema.safeParse({ type: 'merge-pr', repo: 'acme/x', number: 1 }).success).toBe(
			false
		)
		expect(ActionSchema.safeParse({ type: 'approve-issue', repo: '../x', number: 1 }).success).toBe(
			false
		)
		expect(
			ActionSchema.safeParse({ type: 'approve-issue', repo: 'acme/x', number: 0 }).success
		).toBe(false)
	})
	it('only acts on watched owners', async () => {
		expect(repoAllowed('evil/x', OWNERS)).toBe(false)
		expect(repoAllowed('ACME/x', OWNERS)).toBe(true)
		const { call, calls } = fake()
		await expect(
			runAction({ type: 'approve-issue', repo: 'evil/x', number: 1 }, call, OWNERS)
		).rejects.toBeInstanceOf(ActionError)
		expect(calls).toEqual([])
	})
	it('comments before it adds the label', async () => {
		const { call, calls } = fake({ 'GET /repos/acme/x/issues/5': issue('ai-suggested') })
		await runAction({ type: 'approve-issue', repo: 'acme/x', number: 5 }, call, OWNERS)
		expect(calls.map(([m, p]) => `${m} ${p}`)).toEqual([
			'GET /repos/acme/x/issues/5',
			'POST /repos/acme/x/issues/5/comments',
			'POST /repos/acme/x/issues/5/labels',
		])
		expect(calls[2]?.[2]).toEqual({ labels: ['ai-ready'] })
	})
	it('refuses a stale click and a PR', async () => {
		const stale = fake({ 'GET /repos/acme/x/issues/5': issue('ai-ready') })
		await expect(
			runAction({ type: 'hold-issue', repo: 'acme/x', number: 5 }, stale.call, OWNERS)
		).rejects.toMatchObject({ status: 409 })
		expect(stale.calls).toHaveLength(1)
		const pr = fake({
			'GET /repos/acme/x/issues/5': { ...issue('ai-suggested'), pull_request: {} },
		})
		await expect(
			runAction({ type: 'hold-issue', repo: 'acme/x', number: 5 }, pr.call, OWNERS)
		).rejects.toMatchObject({ status: 400 })
	})
	it('answer posts a comment and changes no label', async () => {
		const { call, calls } = fake()
		await runAction(
			{ type: 'answer-issue', repo: 'acme/x', number: 2, comment: 'kill' },
			call,
			OWNERS
		)
		expect(calls).toEqual([['POST', '/repos/acme/x/issues/2/comments', { body: 'kill' }]])
	})
	it('a rejection needs a comment; approval sends only approvable environments', async () => {
		const { call, calls } = fake({
			'GET /repos/acme/x/actions/runs/9/pending_deployments': [
				{ environment: { id: 1 }, current_user_can_approve: true },
				{ environment: { id: 2 }, current_user_can_approve: false },
			],
		})
		await expect(
			runAction(
				{ type: 'review-deploy', repo: 'acme/x', runId: 9, approve: false, comment: '' },
				call,
				OWNERS
			)
		).rejects.toMatchObject({ status: 400 })
		await runAction(
			{ type: 'review-deploy', repo: 'acme/x', runId: 9, approve: true, comment: '' },
			call,
			OWNERS
		)
		expect(calls.at(-1)?.[2]).toMatchObject({ environment_ids: [1], state: 'approved' })
	})
	it('give-go only comments on an open Version Packages PR', async () => {
		const bad = fake({ 'GET /repos/acme/x/pulls/3': { title: 'feat: x', state: 'open' } })
		await expect(
			runAction({ type: 'release-go', repo: 'acme/x', number: 3, go: true }, bad.call, OWNERS)
		).rejects.toMatchObject({ status: 400 })
		const ok = fake({
			'GET /repos/acme/x/pulls/3': { title: 'chore: version packages', state: 'open' },
		})
		await runAction({ type: 'release-go', repo: 'acme/x', number: 3, go: true }, ok.call, OWNERS)
		expect(ok.calls.map(([m, p]) => `${m} ${p}`)).toEqual([
			'GET /repos/acme/x/pulls/3',
			'POST /repos/acme/x/issues/3/comments',
		])
	})
})

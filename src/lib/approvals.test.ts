import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.stubEnv('GITHUB_TRUSTED_AUTHORS', 'acme-bot')

const { bumpOfBody, kindOf, packagesOfBody, severityOf, sortIssues, toIssue } = await import(
	'./approvals'
)

const raw = (labels: string[], over: Record<string, unknown> = {}) => ({
	number: 1,
	title: 't',
	url: 'https://github.com/acme/x/issues/1',
	body: '🤖 *Automated — `@Jazz` 🐝 (Buzz agent) via ai-loop.*',
	createdAt: '2026-12-01T00:00:00Z',
	author: { login: 'acme-bot' },
	repository: { nameWithOwner: 'acme/x' },
	labels: { nodes: labels.map((name) => ({ name })) },
	...over,
})

describe('approvals', () => {
	it('classifies by label, blocked first', () => {
		expect(kindOf(['ai-suggested', 'ai-blocked'])).toBe('blocked')
		expect(kindOf(['ai-suggested', 'holding'])).toBe('holding')
		expect(kindOf(['ai-suggested'])).toBe('suggested')
		expect(kindOf(['bug'])).toBeNull()
	})
	it('picks the highest severity', () => {
		expect(severityOf(['fix-p1', 'bug-p2'])).toBe('fix-p1')
		expect(severityOf([])).toBeNull()
	})
	it('sorts by severity then age', () => {
		const a = toIssue(raw(['ai-suggested', 'bug-p2']))
		const b = toIssue(raw(['ai-suggested', 'bug-p1'], { createdAt: '2026-12-05T00:00:00Z' }))
		const c = toIssue(raw(['ai-suggested'], { createdAt: '2026-11-01T00:00:00Z' }))
		if (!a || !b || !c) throw new Error('null')
		expect(sortIssues([c, a, b])).toEqual([b, a, c])
	})
	it('names the filer only for a trusted author', () => {
		expect(toIssue(raw(['ai-suggested']))?.filedBy).toBe('Jazz')
		expect(toIssue(raw(['ai-suggested'], { author: { login: 'stranger' } }))?.filedBy).toBeNull()
	})
	it('reads the bump and packages from a Changesets body', () => {
		const body =
			'## @acme/pkg@2.0.0\n\n### Major Changes\n\n- x\n\n## other@1.1.0\n\n### Minor Changes'
		expect(bumpOfBody(body)).toBe('major')
		expect(bumpOfBody('### Minor Changes')).toBe('minor')
		expect(bumpOfBody('### Patch Changes')).toBe('patch')
		expect(packagesOfBody(body)).toEqual(['@acme/pkg', 'other'])
	})
})

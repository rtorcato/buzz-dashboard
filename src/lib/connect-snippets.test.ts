import { describe, expect, it } from 'vitest'
import { shQuote, slugAgentId, snippetsFor, TOKEN_VAR, testPost } from './connect-snippets'
import { IngestBodySchema } from './event-ingest'

// #208: the snippets on the Connect step.

const input = {
	platform: 'claude-code',
	endpoint: 'https://hive.example.internal/api/events',
	agent: 'Sable',
	agentId: 'sable',
	token: 'hive_evt_abc',
}

describe('shQuote', () => {
	it('survives a single quote', () => {
		expect(shQuote("it's")).toBe(`'it'\\''s'`)
	})
})

describe('snippetsFor', () => {
	it('gives Claude Code settings.json, Environment and curl', () => {
		const s = snippetsFor(input)
		expect(s.map((x) => x.id)).toEqual(['settings', 'env', 'curl'])
		const json = JSON.parse(s[0]?.code ?? '')
		expect(json.env).toEqual({ HIVE_EVT_URL: input.endpoint, HIVE_EVT_TOKEN: 'hive_evt_abc' })
		const cmd: string = json.hooks.Stop[0].hooks[0].command
		expect(cmd).toContain('"$HIVE_EVT_URL"')
		expect(cmd).toContain('"agentId":"sable"')
	})
	it('gives GitHub Actions a workflow step that reads the secret', () => {
		const s = snippetsFor({ ...input, platform: 'github-actions' })
		expect(s.map((x) => x.id)).toEqual(['workflow', 'env', 'curl'])
		expect(s[0]?.code).toContain('${{ secrets.HIVE_EVT_TOKEN }}')
		expect(s[0]?.code).not.toContain('hive_evt_abc')
	})
	it('gives a webhook platform the generic POST with its name filled in', () => {
		const s = snippetsFor({ ...input, platform: 'n8n' })
		expect(s.map((x) => x.id)).toEqual(['env', 'curl'])
		expect(s[1]?.code).toContain('Hello from n8n')
		expect(s[1]?.code).toContain('Authorization: Bearer hive_evt_abc')
	})
	it('falls back to the placeholder when the token is not known here', () => {
		const code = snippetsFor({ ...input, platform: 'codex', token: null })[1]?.code
		expect(code).toContain(`Bearer ${TOKEN_VAR}`)
	})
	it('posts a body the ingest endpoint accepts', () => {
		const m = testPost(input).match(/--json '([\s\S]*)'$/)
		const body = JSON.parse(m?.[1] ?? '{}')
		expect(IngestBodySchema.safeParse(body).success).toBe(true)
	})
	it('keeps an awkward name inside its quotes', () => {
		const code = testPost({ ...input, agent: `O'Neil "x"`, agentId: 'oneil' })
		expect(code).toContain(`O'\\''Neil \\"x\\"`)
	})
})

describe('slugAgentId', () => {
	it('makes a stable lowercase id', () => {
		expect(slugAgentId('Sable')).toBe('sable')
		expect(slugAgentId('  Nightly Audit! ')).toBe('nightly-audit')
		expect(slugAgentId('Zoë')).toBe('zoe')
		expect(slugAgentId('!!!')).toBe('')
	})
})

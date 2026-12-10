import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
	GUIDED_SNIPPET_PLATFORMS,
	type SnippetInput,
	shQuote,
	slugAgentId,
	snippetsFor,
	TOKEN_VAR,
	testPost,
} from './connect-snippets'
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
		const code = snippetsFor({ ...input, platform: 'n8n', token: null })[1]?.code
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

// #209: run each Guided hook command against a fake curl that records its
// argv, so the test checks what the shell actually passes, not string shapes.
const dir = mkdtempSync(join(tmpdir(), 'hive-snippets-'))
const argvFile = join(dir, 'argv.json')
writeFileSync(
	join(dir, 'curl'),
	`#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)))\n`
)
chmodSync(join(dir, 'curl'), 0o755)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
	NODE_ENV: 'test',
	PATH: `${dir}:${process.env['PATH']}`,
	HOME: dir,
	...extra,
})

/** Runs argv with the fake curl first on PATH; returns what curl was given. */
function runCurl(argv: string[], extra?: Record<string, string>) {
	rmSync(argvFile, { force: true })
	const [cmd, ...args] = argv
	const stdout = execFileSync(cmd ?? 'sh', args, { env: env(extra), encoding: 'utf8' })
	const got: string[] = JSON.parse(readFileSync(argvFile, 'utf8'))
	const at = (flag: string) => got[got.indexOf(flag) + 1]
	return {
		stdout,
		url: got.find((a) => a.startsWith('https://')),
		auth: at('-H'),
		body: JSON.parse(at('--json') ?? '{}'),
	}
}

const awkward = { ...input, agent: `O'Neil "x" $HOME`, agentId: 'oneil' }

function expectCarries(r: ReturnType<typeof runCurl>, i: typeof input, token = i.token) {
	expect(r.url).toBe(i.endpoint)
	expect(r.auth).toBe(`Authorization: Bearer ${token}`)
	expect(r.body.agentId).toBe(i.agentId)
	expect(r.body.agent).toBe(i.agent)
	expect(IngestBodySchema.safeParse(r.body).success).toBe(true)
}

const first = (platform: string, i: SnippetInput = input) => snippetsFor({ ...i, platform })[0]

describe('Guided snippets (#209)', () => {
	it('gives every Guided platform its own tab ahead of Environment and curl', () => {
		for (const platform of GUIDED_SNIPPET_PLATFORMS) {
			const ids = snippetsFor({ ...input, platform }).map((x) => x.id)
			expect(ids.slice(1), platform).toEqual(['env', 'curl'])
			expect(ids[0], platform).not.toMatch(/^(env|curl)$/)
		}
	})

	it('Codex: a notify argv in config.toml that posts the turn', () => {
		for (const i of [input, awkward]) {
			const s = first('codex', i)
			expect(s?.lang).toBe('toml')
			const m = s?.code.match(/^notify = (\[.*\])$/)
			const argv: string[] = JSON.parse(m?.[1] ?? '[]')
			expect(argv.slice(0, 2)).toEqual(['sh', '-c'])
			// Codex appends the turn's JSON as the last argument.
			const r = runCurl([...argv, '{"type":"agent-turn-complete"}'])
			expectCarries(r, i)
			expect(r.body.kind).toBe('turn')
		}
	})

	it('Cursor: a stop hook in hooks.json that prints a JSON object', () => {
		for (const i of [input, awkward]) {
			const json = JSON.parse(first('cursor', i)?.code ?? '')
			expect(json.version).toBe(1)
			const r = runCurl(['sh', '-c', json.hooks.stop[0].command])
			expectCarries(r, i)
			expect(JSON.parse(r.stdout)).toEqual({})
		}
	})

	it('Gemini CLI: an AfterAgent hook in settings.json that prints a JSON object', () => {
		for (const i of [input, awkward]) {
			const json = JSON.parse(first('gemini-cli', i)?.code ?? '')
			const hook = json.hooks.AfterAgent[0].hooks[0]
			expect(hook.type).toBe('command')
			const r = runCurl(['sh', '-c', hook.command])
			expectCarries(r, i)
			expect(JSON.parse(r.stdout)).toEqual({})
		}
	})

	it('hook commands read HIVE_EVT_TOKEN when the token is not known here', () => {
		const json = JSON.parse(first('cursor', { ...input, token: null })?.code ?? '')
		const r = runCurl(['sh', '-c', json.hooks.stop[0].command], { HIVE_EVT_TOKEN: 'hive_evt_env' })
		expectCarries(r, input, 'hive_evt_env')
	})

	it('Shell: one curl line that reads the token from the environment', () => {
		for (const i of [input, awkward]) {
			const code = first('shell', i)?.code ?? ''
			expect(code).not.toContain('hive_evt_abc')
			const r = runCurl(['sh', '-c', code], { HIVE_EVT_TOKEN: 'hive_evt_abc' })
			expectCarries(r, i)
		}
	})

	it('Node: a fetch that posts the body with the bearer token', () => {
		for (const i of [input, awkward]) {
			const code = first('node', i)?.code ?? ''
			expect(code).not.toContain('hive_evt_abc')
			const stub = `globalThis.fetch = async (url, o) => { console.log(JSON.stringify({ url, auth: 'Authorization: ' + o.headers.Authorization, body: JSON.parse(o.body) })); return { ok: true } };`
			const out = execFileSync(
				process.execPath,
				['--input-type=module', '-e', `${stub}\n${code}`],
				{
					env: env({ HIVE_EVT_TOKEN: 'hive_evt_abc' }),
					encoding: 'utf8',
				}
			)
			const r = JSON.parse(out)
			expectCarries({ ...r, stdout: '' }, i)
		}
	})

	it('Python: valid source that posts the body with the bearer token', () => {
		let python = true
		try {
			execFileSync('python3', ['-c', 'pass'])
		} catch {
			python = false
		}
		for (const i of [input, awkward]) {
			const code = first('python', i)?.code ?? ''
			expect(code).not.toContain('hive_evt_abc')
			expect(code).toContain(JSON.stringify(i.endpoint))
			if (!python) continue
			// A stand-in requests module records the call instead of sending it.
			writeFileSync(
				join(dir, 'requests.py'),
				'import json\nclass R:\n    def raise_for_status(self): pass\ndef post(url, headers, json, timeout):\n    import json as j\n    print(j.dumps({"url": url, "auth": "Authorization: " + headers["Authorization"], "body": json}))\n    return R()\n'
			)
			const out = execFileSync('python3', ['-c', code], {
				env: env({ HIVE_EVT_TOKEN: 'hive_evt_abc', PYTHONPATH: dir }),
				encoding: 'utf8',
			})
			expectCarries({ ...JSON.parse(out), stdout: '' }, i)
		}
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

import { platformName } from './platforms'

// The snippets on the Connect step of the agent onboarding flow (#208, #209).
// Pure: every string is built here and tested, so a quote in an agent name
// can't break the command it lands in. Guided snippets cover Claude Code,
// Codex, Cursor, Gemini CLI, GitHub Actions and Python, Node and shell
// scripts; every other platform gets the generic webhook POST with its own
// name filled in. Each Guided snippet is checked against the platform's docs
// in apps/docs/docs/connect-snippets.md.

/** A token placeholder for the second agent on a platform, who skips the token step. */
export const TOKEN_VAR = '$HIVE_EVT_TOKEN'

export type SnippetInput = {
	/** The ingest platform name. */
	platform: string
	/** Where to POST: `<origin>/api/events`. */
	endpoint: string
	/** Display name, sent as `agent`. */
	agent: string
	/** Sent as `agentId`. */
	agentId: string
	/** The full token when this session just created it, else the placeholder is used. */
	token?: string | null
}

export type Snippet = {
	id: string
	label: string
	/** A short comment line shown above the code, or null. */
	note: string | null
	code: string
	/** The shell or file kind, for the copy button's label only. */
	lang: 'json' | 'sh' | 'yaml' | 'toml' | 'python' | 'js'
}

/** `'` quoted for a POSIX shell. */
export const shQuote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`

const tokenOf = (i: SnippetInput) => i.token || TOKEN_VAR

/** The JSON body the snippets POST. `kind` and `title` are the caller's. */
export function eventBody(i: SnippetInput, kind: string, title: string): string {
	return JSON.stringify({ agentId: i.agentId, agent: i.agent, kind, title })
}

/** The one-line curl that posts an event: the snippet's test. */
export function curlLine(i: SnippetInput, kind: string, title: string): string {
	return [
		`curl -sS ${shQuote(i.endpoint)}`,
		`  -H ${shQuote(`Authorization: Bearer ${tokenOf(i)}`)}`,
		`  --json ${shQuote(eventBody(i, kind, title))}`,
	].join(' \\\n')
}

/** The curl as a hook command, reading the URL and token from the environment. */
function hookCommand(i: SnippetInput, kind: string, title: string): string {
	return `curl -fsS "$HIVE_EVT_URL" -H "Authorization: Bearer $HIVE_EVT_TOKEN" --json ${shQuote(eventBody(i, kind, title))}`
}

/** The test post the Waiting step offers: a note from this agent. */
export const testPost = (i: SnippetInput) =>
	curlLine(i, 'note', `Hello from ${platformName(i.platform)}`)

/**
 * The Authorization header as one shell word. A known token is inlined; the
 * placeholder stays in double quotes so it expands where HIVE_EVT_TOKEN is set.
 */
function authArg(i: SnippetInput): string {
	return i.token
		? shQuote(`Authorization: Bearer ${i.token}`)
		: `"Authorization: Bearer ${TOKEN_VAR}"`
}

/**
 * A self-contained curl for hooks whose environment we can't count on (Codex
 * filters variables named *TOKEN*, Gemini CLI sanitizes it): URL and token
 * inline, a 10 s cap so a slow dashboard never stalls the agent.
 */
export function inlineCurl(i: SnippetInput, kind: string, title: string): string {
	return `curl -fsS -m 10 ${shQuote(i.endpoint)} -H ${authArg(i)} --json ${shQuote(eventBody(i, kind, title))}`
}

/** The curl for a hook that must print a JSON object and never fail the turn. */
const jsonHookCommand = (i: SnippetInput, kind: string, title: string) =>
	`${inlineCurl(i, kind, title)} >/dev/null 2>&1; echo '{}'`

function codexNotify(i: SnippetInput): Snippet {
	// Codex runs notify as argv and appends the turn's JSON as one more
	// argument, which `sh -c` takes as $1 and the command ignores.
	const argv = [
		'sh',
		'-c',
		`${inlineCurl(i, 'turn', 'Turn finished')} >/dev/null 2>&1 || true`,
		'hive-notify',
	]
	return {
		id: 'config',
		label: 'config.toml',
		note: `~/.codex/config.toml on the machine running ${i.agent}, above any [table]. Codex runs it after each turn.`,
		lang: 'toml',
		// A JSON array of strings is a valid TOML inline array.
		code: `notify = ${JSON.stringify(argv)}`,
	}
}

function cursorHooks(i: SnippetInput): Snippet {
	const hooks = {
		version: 1,
		hooks: { stop: [{ command: jsonHookCommand(i, 'turn', 'Agent finished') }] },
	}
	return {
		id: 'hooks',
		label: 'hooks.json',
		note: `~/.cursor/hooks.json on the machine running ${i.agent}. The stop hook runs when the agent finishes.`,
		lang: 'json',
		code: JSON.stringify(hooks, null, 2),
	}
}

function geminiSettings(i: SnippetInput): Snippet {
	const settings = {
		hooks: {
			AfterAgent: [
				{
					hooks: [
						{
							name: 'buzz-dashboard',
							type: 'command',
							command: jsonHookCommand(i, 'turn', 'Turn finished'),
							timeout: 15000,
						},
					],
				},
			],
		},
	}
	return {
		id: 'settings',
		label: 'settings.json',
		note: `Merge into ~/.gemini/settings.json on the machine running ${i.agent}. AfterAgent runs after each turn.`,
		lang: 'json',
		code: JSON.stringify(settings, null, 2),
	}
}

/** A Python string literal: JSON's escapes are all valid Python. */
const py = (s: string) => JSON.stringify(s)

function pythonScript(i: SnippetInput): Snippet {
	const body = JSON.parse(eventBody(i, 'note', 'Job finished')) as Record<string, string>
	const fields = Object.entries(body)
		.map(([k, v]) => `        ${py(k)}: ${py(v)},`)
		.join('\n')
	return {
		id: 'python',
		label: 'Python',
		note: 'Needs requests. Reads the token from HIVE_EVT_TOKEN (see Environment).',
		lang: 'python',
		code: [
			'import os',
			'',
			'import requests',
			'',
			'requests.post(',
			`    ${py(i.endpoint)},`,
			'    headers={"Authorization": f"Bearer {os.environ[\'HIVE_EVT_TOKEN\']}"},',
			'    json={',
			fields,
			'    },',
			'    timeout=10,',
			').raise_for_status()',
		].join('\n'),
	}
}

function nodeScript(i: SnippetInput): Snippet {
	const body = JSON.parse(eventBody(i, 'note', 'Job finished')) as Record<string, string>
	const fields = Object.entries(body)
		.map(([k, v]) => `    ${k}: ${JSON.stringify(v)},`)
		.join('\n')
	return {
		id: 'node',
		label: 'Node',
		note: 'Node 18 or later, in an .mjs file. Reads the token from HIVE_EVT_TOKEN (see Environment).',
		lang: 'js',
		code: [
			`const res = await fetch(${JSON.stringify(i.endpoint)}, {`,
			"  method: 'POST',",
			'  headers: {',
			'    Authorization: `Bearer ${process.env.HIVE_EVT_TOKEN}`,',
			"    'Content-Type': 'application/json',",
			'  },',
			'  body: JSON.stringify({',
			fields,
			'  }),',
			'  signal: AbortSignal.timeout(10_000),',
			'})',
			'if (!res.ok) throw new Error(`dashboard answered ${res.status}`)',
		].join('\n'),
	}
}

function shellLine(i: SnippetInput): Snippet {
	return {
		id: 'shell',
		label: 'Shell',
		note: 'Add to the end of the job. Reads the token from HIVE_EVT_TOKEN (see Environment). From cron, call a script that holds it: cron treats % specially.',
		lang: 'sh',
		code: `curl -fsS -m 10 ${shQuote(i.endpoint)} -H "Authorization: Bearer $HIVE_EVT_TOKEN" --json ${shQuote(eventBody(i, 'note', 'Job finished'))}`,
	}
}

function envSnippet(i: SnippetInput): Snippet {
	return {
		id: 'env',
		label: 'Environment',
		note: 'Set these where the agent runs, then POST with the curl test.',
		lang: 'sh',
		code: `HIVE_EVT_URL=${shQuote(i.endpoint)}\nHIVE_EVT_TOKEN=${shQuote(tokenOf(i))}`,
	}
}

function curlSnippet(i: SnippetInput): Snippet {
	return {
		id: 'curl',
		label: 'curl test',
		note: null,
		lang: 'sh',
		code: testPost(i),
	}
}

function claudeCodeSettings(i: SnippetInput): Snippet {
	const settings = {
		env: { HIVE_EVT_URL: i.endpoint, HIVE_EVT_TOKEN: tokenOf(i) },
		hooks: {
			Stop: [
				{
					hooks: [
						{
							type: 'command',
							command: hookCommand(i, 'turn', 'Turn finished'),
						},
					],
				},
			],
		},
	}
	return {
		id: 'settings',
		label: 'settings.json',
		note: `~/.claude/settings.json on the machine running ${i.agent}`,
		lang: 'json',
		code: JSON.stringify(settings, null, 2),
	}
}

function githubActionsStep(i: SnippetInput): Snippet {
	const title = 'Workflow finished'
	return {
		id: 'workflow',
		label: 'Workflow step',
		note: 'Store the token as the HIVE_EVT_TOKEN repository secret.',
		lang: 'yaml',
		code: [
			'- name: Report to the dashboard',
			'  if: always()',
			'  env:',
			`    HIVE_EVT_URL: ${JSON.stringify(i.endpoint)}`,
			'    HIVE_EVT_TOKEN: ${{ secrets.HIVE_EVT_TOKEN }}',
			`    HIVE_EVT_BODY: ${JSON.stringify(eventBody(i, 'workflow', title))}`,
			'  run: |',
			'    curl -fsS "$HIVE_EVT_URL" \\',
			'      -H "Authorization: Bearer $HIVE_EVT_TOKEN" \\',
			'      --json "$HIVE_EVT_BODY"',
		].join('\n'),
	}
}

const GUIDED: Record<string, (i: SnippetInput) => Snippet> = {
	'claude-code': claudeCodeSettings,
	codex: codexNotify,
	cursor: cursorHooks,
	'gemini-cli': geminiSettings,
	'github-actions': githubActionsStep,
	python: pythonScript,
	node: nodeScript,
	shell: shellLine,
}

/** The platforms with a ready-made tab, for the picker's Guided tag. */
export const GUIDED_SNIPPET_PLATFORMS = Object.keys(GUIDED)

/**
 * The tabs for a platform: its ready-made snippet when it has one, then
 * Environment and the generic curl POST with the platform name in the title.
 */
export function snippetsFor(i: SnippetInput): Snippet[] {
	const guided = GUIDED[i.platform]
	return [...(guided ? [guided(i)] : []), envSnippet(i), curlSnippet(i)]
}

/** A stable agent ID from a display name: lowercase, dashes, up to 64 characters. */
export function slugAgentId(name: string): string {
	return name
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 64)
}

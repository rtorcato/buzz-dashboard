import { platformName } from './platforms'

// The snippets on the Connect step of the agent onboarding flow (#208). Pure:
// every string is built here and tested, so a quote in an agent name can't
// break the command it lands in. Guided snippets cover Claude Code and GitHub
// Actions; every other platform gets the generic webhook POST with its own
// name filled in. The other Guided platforms are a separate issue.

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
	lang: 'json' | 'sh' | 'yaml'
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

/**
 * The tabs for a platform. Claude Code gets settings.json, GitHub Actions a
 * workflow step, and everyone gets Environment and the generic curl POST with
 * the platform name in the title.
 */
export function snippetsFor(i: SnippetInput): Snippet[] {
	const first =
		i.platform === 'claude-code'
			? [claudeCodeSettings(i)]
			: i.platform === 'github-actions'
				? [githubActionsStep(i)]
				: []
	return [...first, envSnippet(i), curlSnippet(i)]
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

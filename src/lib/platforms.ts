import { PLATFORM_RE } from './event-ingest'

// The platform catalog behind Settings → Sources → Connect an agent (#208), to
// the v3 picker boards signed off in #201. Pure, so the picker, the badge and
// the tests share one list. A platform's `key` is the ingest platform name its
// token is stored under; `logo` is a file in public/platform-logos.

export type PlatformGroup =
	| 'Coding agents'
	| 'CI and CD'
	| 'Agent frameworks'
	| 'Automation'
	| 'Clouds and runtimes'
	| 'Scripts'

export type Platform = {
	/** The ingest platform name: lowercase, digits, dashes. */
	key: string
	name: string
	/** How it connects, in a few words. */
	method: string
	group: PlatformGroup
	/** Guided platforms get a ready-made snippet; the rest get the webhook one. */
	tier: 'guided' | 'webhook'
	/** File stem in public/platform-logos, when there is a mark. */
	logo?: string
}

export const PLATFORM_GROUPS: PlatformGroup[] = [
	'Coding agents',
	'CI and CD',
	'Agent frameworks',
	'Automation',
	'Clouds and runtimes',
	'Scripts',
]

/** The chip labels on the picker, in order; "All" first. */
export const CATEGORY_CHIPS: { label: string; group: PlatformGroup | null }[] = [
	{ label: 'All', group: null },
	{ label: 'Coding agents', group: 'Coding agents' },
	{ label: 'CI and CD', group: 'CI and CD' },
	{ label: 'Frameworks', group: 'Agent frameworks' },
	{ label: 'Automation', group: 'Automation' },
	{ label: 'Clouds', group: 'Clouds and runtimes' },
	{ label: 'Scripts', group: 'Scripts' },
]

/**
 * Platforms with a ready-made snippet in connect-snippets.ts (`snippetsFor`).
 * Everything else is Webhook, so the picker never promises a snippet the Connect
 * step can't show. A test keeps this in step with GUIDED_SNIPPET_PLATFORMS.
 */
const GUIDED_PLATFORMS = new Set([
	'claude-code',
	'codex',
	'cursor',
	'gemini-cli',
	'github-actions',
	'python',
	'node',
	'shell',
])

const p = (
	key: string,
	name: string,
	method: string,
	group: PlatformGroup,
	logo?: string
): Platform => ({
	key,
	name,
	method,
	group,
	tier: GUIDED_PLATFORMS.has(key) ? 'guided' : 'webhook',
	logo: logo ?? key,
})

/** The 35 platforms on the v3 boards. Buzz is a source, not a token platform. */
export const PLATFORMS: Platform[] = [
	p('claude-code', 'Claude Code', 'Hooks in settings.json', 'Coding agents', 'claudecode'),
	p('codex', 'Codex', 'notify command in config.toml', 'Coding agents'),
	p('cursor', 'Cursor', 'Hooks in hooks.json', 'Coding agents'),
	p('gemini-cli', 'Gemini CLI', 'Hooks in settings.json', 'Coding agents', 'gemini'),
	p(
		'github-copilot',
		'GitHub Copilot agent',
		'Setup step posts on finish',
		'Coding agents',
		'copilot'
	),
	p('windsurf', 'Windsurf', 'POST from a Cascade workflow', 'Coding agents'),
	p('cline', 'Cline', 'POST from a hook script', 'Coding agents'),
	p('goose', 'Goose', 'POST from a recipe', 'Coding agents'),
	p('kiro', 'Kiro', 'Agent hook runs curl', 'Coding agents'),
	p('openhands', 'OpenHands', 'POST from the runtime', 'Coding agents'),
	p('devin', 'Devin', 'Session webhook', 'Coding agents'),

	p('github-actions', 'GitHub Actions', 'A workflow step', 'CI and CD', 'githubactions'),
	p('gitlab-ci', 'GitLab CI', 'after_script in .gitlab-ci.yml', 'CI and CD', 'gitlab'),
	p('jenkins', 'Jenkins', 'post block in the Jenkinsfile', 'CI and CD'),
	p('circleci', 'CircleCI', 'A final job step', 'CI and CD'),
	p('buildkite', 'Buildkite', 'A post-command hook', 'CI and CD'),

	p('langchain', 'LangChain and LangGraph', 'A callback handler', 'Agent frameworks'),
	p('crewai', 'CrewAI', 'step_callback and task_callback', 'Agent frameworks'),
	p('vercel-ai-sdk', 'Vercel AI SDK', 'onFinish and onError', 'Agent frameworks', 'vercel'),
	p('openai-agents', 'OpenAI Agents SDK', 'A tracing processor', 'Agent frameworks', 'openai'),
	p('claude-agent-sdk', 'Claude Agent SDK', 'Hooks on the query', 'Agent frameworks', 'claude'),
	p('temporal', 'Temporal', 'An activity interceptor', 'Agent frameworks'),

	p('n8n', 'n8n', 'HTTP Request node', 'Automation'),
	p('zapier', 'Zapier', 'Webhooks by Zapier', 'Automation'),
	p('make', 'Make', 'HTTP module', 'Automation'),
	p('airflow', 'Apache Airflow', 'on_failure_callback', 'Automation'),

	p(
		'cloudflare-workers',
		'Cloudflare Workers',
		'fetch inside waitUntil',
		'Clouds and runtimes',
		'cfworkers'
	),
	p(
		'bedrock-agents',
		'Amazon Bedrock Agents',
		'A Lambda action group',
		'Clouds and runtimes',
		'bedrock'
	),
	p('vertex-ai', 'Vertex AI Agent Engine', 'POST from the agent', 'Clouds and runtimes', 'vertex'),
	p('hugging-face', 'Hugging Face', 'POST from a Space', 'Clouds and runtimes', 'huggingface'),
	p('kubernetes', 'Kubernetes CronJob', 'curl in the container', 'Clouds and runtimes'),

	p('python', 'Python script', 'requests.post, 6 lines', 'Scripts'),
	p('node', 'Node script', 'fetch, 6 lines', 'Scripts'),
	p('shell', 'Shell or cron', 'One curl line', 'Scripts', 'bash'),
]

/** Buzz agents come from the relay: no token, no picker row to continue with. */
export const BUZZ_PLATFORM = {
	key: 'buzz',
	name: 'Buzz',
	method: 'Read from the relay. No token needed.',
} as const

export const CUSTOM_PLATFORM_LABEL = 'Something else'

/** The 36 rows the picker searches over: the catalog, Buzz and "Something else". */
export const PLATFORM_COUNT = PLATFORMS.length + 2

export const platformByKey = (key: string): Platform | undefined =>
	PLATFORMS.find((x) => x.key === key)

/** A display name for any platform key, catalog or custom. */
export function platformName(key: string): string {
	if (key === BUZZ_PLATFORM.key) return BUZZ_PLATFORM.name
	// Not an agent platform: where Needs you's PRs and releases come from.
	if (key === 'github') return 'GitHub'
	return platformByKey(key)?.name ?? key
}

/** The logo file for a platform key, or null for a custom one. */
export function platformLogo(key: string): { src: string; invert: boolean } | null {
	const logo = platformByKey(key)?.logo
	if (!logo) return null
	return { src: `/platform-logos/${logo}.svg`, invert: INVERT.has(logo) }
}

/** Dark marks drawn in white: Goose and OpenAI ship as black, the rest are tinted in the file. */
const INVERT = new Set(['goose', 'openai'])

/** Whether a row matches the search box: name, method or key, any case. */
export function matchesQuery(
	x: { name: string; method: string; key?: string },
	q: string
): boolean {
	const n = q.trim().toLowerCase()
	if (!n) return true
	return `${x.name} ${x.method} ${x.key ?? ''}`.toLowerCase().includes(n)
}

/** Why `raw` can't be a custom platform name, or null when it can. */
export function customPlatformError(raw: string, taken: string[]): string | null {
	const v = raw.trim()
	if (!v) return 'Enter a platform name.'
	if (!PLATFORM_RE.test(v)) {
		return 'Lowercase letters, digits and dashes only, starting with a letter or digit.'
	}
	if (v === BUZZ_PLATFORM.key) return 'Buzz agents come from the relay and need no token.'
	if (taken.includes(v)) return 'That platform already has a token. Pick it from Connected.'
	return null
}

export type PickerRow = {
	key: string
	name: string
	method: string
	tier: 'guided' | 'webhook'
	logo: string | null
	/** Has an ingest token already. */
	token: boolean
	/** Agents reporting under that token, when known. */
	agents: number
}

export type PickerGroup = { label: string; rows: PickerRow[] }

/**
 * The picker's groups for a search and category chip. "Connected" leads: Buzz
 * and every platform with a token (catalog or custom). Catalog platforms that
 * are connected leave their category.
 */
export function pickerGroups(opts: {
	query: string
	category: PlatformGroup | null
	tokens: { platform: string; agents?: number }[]
	buzzConnected: boolean
}): PickerGroup[] {
	const { query, category } = opts
	const have = new Map(opts.tokens.map((t) => [t.platform, t.agents ?? 0]))
	const toRow = (x: Platform): PickerRow => ({
		key: x.key,
		name: x.name,
		method: x.method,
		tier: x.tier,
		logo: x.logo ?? null,
		token: have.has(x.key),
		agents: have.get(x.key) ?? 0,
	})

	const connected: PickerRow[] = []
	const groups: PickerGroup[] = []
	if (opts.buzzConnected && !category && matchesQuery(BUZZ_PLATFORM, query)) {
		connected.push({
			key: BUZZ_PLATFORM.key,
			name: BUZZ_PLATFORM.name,
			method: BUZZ_PLATFORM.method,
			tier: 'guided',
			logo: null,
			token: false,
			agents: 0,
		})
	}
	const catalogKeys = new Set(PLATFORMS.map((x) => x.key))
	for (const x of PLATFORMS) {
		if (category && x.group !== category) continue
		if (!matchesQuery(x, query)) continue
		if (have.has(x.key)) connected.push(toRow(x))
	}
	if (!category) {
		for (const t of opts.tokens) {
			if (catalogKeys.has(t.platform)) continue
			const row: PickerRow = {
				key: t.platform,
				name: t.platform,
				method: 'Custom platform',
				tier: 'webhook',
				logo: null,
				token: true,
				agents: t.agents ?? 0,
			}
			if (matchesQuery(row, query)) connected.push(row)
		}
	}
	if (connected.length) groups.push({ label: 'Connected', rows: connected })

	for (const g of PLATFORM_GROUPS) {
		if (category && g !== category) continue
		const rows = PLATFORMS.filter(
			(x) => x.group === g && !have.has(x.key) && matchesQuery(x, query)
		).map(toRow)
		if (rows.length) groups.push({ label: g, rows })
	}
	return groups
}

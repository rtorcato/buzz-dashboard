import { createHash } from 'node:crypto'
import type { HostFeed } from './agent-drift'
import type { ChannelMap, ChannelMember, ChannelRow } from './channels'
import type { Hive } from './hive'
import type { Job, JobsFeed, RunDot } from './jobs-parse'
import type { MediaEnv, MediaFile } from './media'
import type { NeedsYouRow } from './needs-you'
import type { Runtime, StatusFeed } from './status-feed'

// Sample data for the docs screenshots (scripts/capture-screens.mjs). Every
// name, key, channel and repo here is made up. It loads only with
// BUZZ_SAMPLE_DATA=1 under `next dev`, never in a production build.
export const sampleMode = () =>
	process.env['BUZZ_SAMPLE_DATA'] === '1' && process.env.NODE_ENV !== 'production'

const nowS = () => Math.floor(Date.now() / 1000)
const fakeKey = (name: string) => createHash('sha256').update(`sample-${name}`).digest('hex')

// name, role, home channel, seconds since last message, messages (newest
// first), 7-day message counts.
const AGENTS: [string, string, string, number, string[], number[]][] = [
	[
		'Atlas',
		'Lead: routes issues and keeps the queue moving',
		'general',
		4 * 60,
		[
			'Routed example-app#42 to Fern, docs PR to Briar',
			'Morning roll call: 4 PRs in review, 1 blocked',
			'Fern takes example-app#42, Briar the quick start',
		],
		[14, 22, 18, 25, 19, 27, 21],
	],
	[
		'Briar',
		'Writer: READMEs, docs and release notes',
		'docs',
		9 * 60,
		['Docs PR up: quick start now uses the published image'],
		[6, 9, 4, 11, 8, 7, 9],
	],
	[
		'Cobalt',
		'Code reviewer',
		'reviews',
		22 * 60,
		['Review passed on example-lib#118, handing to security'],
		[10, 12, 15, 9, 14, 13, 11],
	],
	[
		'Dune',
		'Researcher: spikes before code',
		'research',
		70 * 60,
		['Findings posted: lockfile drift comes from the CI cache'],
		[3, 5, 2, 6, 4, 3, 4],
	],
	[
		'Ember',
		'Security reviewer',
		'security',
		3 * 3600,
		['Audit done for v2.4.0, no blockers'],
		[7, 4, 6, 5, 8, 6, 2],
	],
	[
		'Fern',
		'Coder: TypeScript and React',
		'example-app',
		2 * 60,
		[
			'PR up for example-app#42: empty state for the search page',
			'Typecheck, lint and tests pass; checking it in a browser',
			'Picked up example-app#42',
			'Reading the search page and its empty state',
		],
		[12, 18, 16, 20, 15, 22, 17],
	],
]

export function sampleHive(): Hive {
	const t = nowS()
	const agents = AGENTS.map(([name, role, channel, ago, texts, daily]) => ({
		name,
		role,
		picture: null,
		pubkeys: [fakeKey(name)],
		lastSeenAt: t - ago,
		workingOn: texts[0] ?? null,
		homeChannel: channel,
		messagesToday: daily[6] ?? 0,
		daily,
		messages: texts.map((text, i) => ({
			id: `${name}-${i}`,
			at: t - ago - i * 1900,
			channel,
			text,
		})),
		formerNames: [],
	}))
	return { agents, feed: [], hourly: Array(24).fill(0), channels: {} }
}

// Channels for the map: made-up names. Ember's "security" and Dune's
// "research" are private and the sample dashboard isn't a member.
export function sampleChannelMap(): ChannelMap {
	const t = nowS()
	const person: ChannelMember = {
		pubkey: fakeKey('owner'),
		name: null,
		picture: null,
	}
	const members = (...names: string[]): ChannelMember[] => [
		...names.map((name) => ({ pubkey: fakeKey(name), name, picture: null })),
		person,
	]
	const app = { slug: 'example-app', name: 'example-app', shortLabel: 'EA' }
	const lib = { slug: 'example-lib', name: 'example-lib', shortLabel: 'EL' }
	const row = (r: Partial<ChannelRow> & Pick<ChannelRow, 'id' | 'name'>): ChannelRow => ({
		description: '',
		revision: 0,
		isPrivate: true,
		archived: false,
		readable: true,
		scope: 'unassigned',
		project: null,
		home: false,
		members: [],
		lastMessageAt: null,
		...r,
	})
	const rows: ChannelRow[] = [
		row({
			id: 'c1',
			name: 'example-app',
			scope: 'project',
			project: app,
			home: true,
			members: members('Atlas', 'Cobalt', 'Fern'),
			lastMessageAt: t - 4 * 60,
		}),
		row({
			id: 'c2',
			name: 'example-lib',
			scope: 'project',
			project: lib,
			home: true,
			readable: false,
			members: members('Atlas', 'Cobalt', 'Ember'),
			lastMessageAt: t - 40 * 60,
		}),
		row({
			id: 'c3',
			name: 'general',
			isPrivate: false,
			scope: 'hive_wide',
			members: members('Atlas', 'Briar', 'Cobalt', 'Dune', 'Ember', 'Fern'),
			lastMessageAt: t - 2 * 3600,
		}),
		row({
			id: 'c4',
			name: 'security',
			scope: 'hive_wide',
			readable: false,
			members: members('Atlas', 'Ember'),
			lastMessageAt: t - 3 * 3600,
		}),
		row({
			id: 'c5',
			name: 'research',
			readable: false,
			members: members('Atlas', 'Dune'),
			lastMessageAt: t - 70 * 60,
		}),
		row({
			id: 'c6',
			name: 'example-old',
			archived: true,
			scope: 'project',
			project: lib,
			members: members('Atlas'),
		}),
	]
	return {
		rows,
		registry: true,
		projects: [app, lib],
		choices: [app, lib],
	}
}

/**
 * The owner's channel admin controls on sample data (#169), so the sheet and
 * dialogs can be seen and screenshotted. Signing goes nowhere: there is no
 * relay, and the route refuses without an owner session.
 */
export const sampleChannelAdmin = () => ({
	relayEventsUrl: 'https://relay.example/events',
	dashboard: fakeKey('dashboard'),
	owners: [fakeKey('owner')],
	ownerNpub: null,
	agents: AGENTS.map(([name]) => ({ pubkey: fakeKey(name), name })),
	githubOwner: 'example',
	buzzUrl: null,
})

/** 30 days of messages per day, oldest first, for the agent page. */
export const sampleActivity = () =>
	Array.from({ length: 30 }, (_, i) => 6 + ((i * 7) % 13) + (i > 22 ? 6 : 0))

export function sampleFeed(): StatusFeed {
	const t = nowS()
	const runtime: Record<string, Runtime> = {}
	for (const [name, , , ago] of AGENTS) {
		runtime[fakeKey(name)] = {
			state: name === 'Dune' ? 'stopped' : 'running',
			since: t - 5 * 3600,
			lastTurn: t - ago,
			model: 'claude-sonnet-5-5',
		}
	}
	return {
		publishedAt: t - 90,
		runtime,
		// A 5h pause, so the Needs-you card shows its reset countdown.
		usage: {
			fiveH: 92,
			sevenD: 61,
			paused: true,
			fiveHResetsAt: t + 100 * 60,
			sevenDResetsAt: t + 3 * 86400,
			fiveHPauseAt: 90,
			sevenDPauseAt: 95,
		},
	}
}

// Two hosts for the drift screenshots (#86): Atlas runs on both, Briar's prompt
// and Fern's model differ, and Cobalt matches on both with one copy stopped.
export function sampleHostFeeds(): HostFeed[] {
	const base = sampleFeed()
	const cfg = (model: string, prompt: string) => ({
		runtime: 'claude',
		model,
		respondTo: 'owner',
		promptHash: prompt,
	})
	const on = (host: string, entries: [string, Runtime['state'], string, string][]): HostFeed => ({
		stale: false,
		feed: {
			...base,
			host,
			publishedAt: nowS() - 40,
			runtime: Object.fromEntries(
				entries.map(([name, state, model, prompt]) => [
					fakeKey(name),
					{
						since: nowS() - 3600,
						lastTurn: null,
						...base.runtime[fakeKey(name)],
						state,
						model,
						config: cfg(model, prompt),
					},
				])
			),
		},
	})
	const m = 'claude-sonnet-5-5'
	return [
		on('mac-studio', [
			['Atlas', 'running', m, '19c2e0b4'],
			['Briar', 'running', m, 'a3f9c214'],
			['Cobalt', 'running', m, '5d71aa03'],
			['Dune', 'stopped', m, 'c80b3e77'],
			['Ember', 'running', m, '42e6d9f1'],
			['Fern', 'running', m, '9be04c35'],
		]),
		on('mac-mini', [
			['Atlas', 'running', m, '19c2e0b4'],
			['Briar', 'stopped', m, '7be0d44a'],
			['Cobalt', 'stopped', m, '5d71aa03'],
			['Fern', 'stopped', 'claude-opus-5-5', '9be04c35'],
		]),
	]
}

export const sampleMergeRow = (): NeedsYouRow => ({
	kind: 'merge',
	title: '3 PRs ready to merge',
	detail: 'example-app#44, example-lib#119, example-docs#31',
	count: 3,
	since: new Date((nowS() - 2 * 3600) * 1000).toISOString(),
	// Same shape as mergeKey() in needs-you.ts (a server-only module, so not
	// imported here), so the snooze menu shows in the sample.
	keys: [
		'merge:example/example-app#44',
		'merge:example/example-lib#119',
		'merge:example/example-docs#31',
	],
})

// The capture script answers requests to this host with its own screenshots.
export const SAMPLE_MEDIA_ENV: MediaEnv = {
	baseUrl: 'https://media.example.com',
	accountId: 'sample',
	bucket: 'sample',
	accessKeyId: 'sample',
	secretAccessKey: 'sample',
}

const MEDIA: [string, string, number][] = [
	['example-app', 'empty-states.png', 0],
	['example-app', 'search-mobile.png', 0],
	['example-app', 'board-dark.png', 0],
	['example-app', 'releases-v2.png', 1],
	['example-app', 'timeline.png', 1],
	['example-docs', 'tokens.png', 0],
	['example-docs', 'social-card.png', 0],
	['example-docs', 'gallery.png', 1],
	['example-lib', 'agents-light.png', 0],
	['example-lib', 'hero-v2.png', 0],
]

export function sampleMedia(): MediaFile[] {
	return MEDIA.map(([repo, name, daysAgo], i) => {
		const modified = Date.now() - daysAgo * 86_400_000 - i * 1_500_000
		const date = new Date(modified).toISOString().slice(0, 10)
		return {
			key: `${repo}/${date}/${name}`,
			repo,
			date,
			name,
			size: 120_000 + i * 37_111,
			modified,
		}
	})
}

const dots = (fail = 0): RunDot[] => [
	...Array<RunDot>(10 - fail).fill('ok'),
	...Array<RunDot>(fail).fill('fail'),
]

// name, purpose, schedule, next, minutes since last run, exit, wakes.
const JOBS: [string, string, string, string, number, number, [string, boolean][]][] = [
	[
		'morning-standup',
		'Posts the weekday standup',
		'Weekdays 09:00',
		'next Mon 09:00',
		420,
		127,
		[['Atlas', false]],
	],
	[
		'label-watch',
		'Nudges stalled ai-* items',
		'Every 15 min',
		'next in 6 min',
		9,
		0,
		[
			['Fern (old)', true],
			['Briar', false],
		],
	],
	[
		'ai-ready',
		'Wakes Fern for new ai-ready issues',
		'Every 2 min',
		'next in 1 min',
		1,
		0,
		[['Fern', false]],
	],
	[
		'limit-watch',
		'Reads usage, pauses the hive at the limit',
		'Every 2 min',
		'next in 1 min',
		1,
		0,
		[],
	],
	['worktree-prune', 'Removes merged worktrees', 'Daily 10:00', 'next Sat 10:00', 360, 0, []],
]

export function sampleJobs(): JobsFeed {
	const t = nowS()
	const jobs: Job[] = JOBS.map(([name, purpose, schedule, next, ago, exit, wakes]) => ({
		label: `example.hive.${name}`,
		name,
		purpose,
		schedule,
		next,
		loaded: true,
		paused: false,
		pausedBy: null,
		pausedAt: null,
		pausedReason: null,
		missed: false,
		missedAt: null,
		lastRun: {
			at: t - ago * 60,
			exit,
			durationS: 1.2,
			logLine: exit ? `${name}.sh: line 42: tool: command not found` : 'ok',
		},
		runs: dots(exit ? 2 : 0),
		wakes: wakes.map(([w, stale]) => ({ name: w, stale })),
		script: `bin/${name}.sh`,
		log: `logs/${name}.log`,
		installed: {
			matches: name !== 'worktree-prune',
			ref: 'config/launchd @ abc1234',
		},
	}))
	const template = jobs[3]
	if (!template) return { publishedAt: t - 120, host: 'M4 · example-mac', jobs }
	jobs.push({
		...template,
		label: 'example.hive.daily-summary',
		name: 'daily-summary',
		purpose: 'Posts the end-of-day summary',
		schedule: 'Weekdays 17:00',
		next: 'next Mon 17:00',
		missed: true,
		missedAt: t - 26 * 3600,
		lastRun: null,
		runs: [],
	})
	return { publishedAt: t - 120, host: 'M4 · example-mac', jobs }
}

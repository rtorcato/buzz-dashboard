import 'server-only'

import { fetchText, fetchWithTimeout, HttpError } from '@rtorcato/js-common/fetch'
import { connection } from 'next/server'
import { cache } from 'react'
import type { HostFeed } from './agent-drift'
import { type MediaEnv, parseListing, r2Client, r2Url, readMediaEnv } from './media'
import { sampleFeed, sampleHostFeeds, sampleMode } from './sample-data'

// The status feed (DESIGN.md → "Status feed"): `hive/status.json` in the media
// bucket, written every 5 minutes by a script on the operator's Mac. Read with
// the same read-only R2 token as the Media tab.

/** Sanitized per-agent config (#86): never auth tags, env, keys or prompt text. */
export type AgentConfig = {
	runtime: string | null
	model: string | null
	respondTo: string | null
	/** Hex digest of the prompt text. */
	promptHash: string | null
}

export type Runtime = {
	/** "unknown" for runtimes with no on/off state (Goose agents run per turn). */
	state: 'running' | 'stopped' | 'unknown'
	/** Unix seconds the agent entered `state`. */
	since: number
	/** Unix seconds of the last turn, or null if none. */
	lastTurn: number | null
	/** e.g. "claude-sonnet-5-5", or null if not reported. */
	model: string | null
	/** Absent when the publisher doesn't report config. */
	config?: AgentConfig
}

export type Usage = {
	/** Integer percentages. */
	fiveH: number
	sevenD: number
	paused: boolean
	/** Unix seconds, or null if not reported. */
	fiveHResetsAt: number | null
	sevenDResetsAt: number | null
	/** The % each window pauses the hive at, or null if not reported. */
	fiveHPauseAt: number | null
	sevenDPauseAt: number | null
}

export type StatusFeed = {
	/** Unix seconds. */
	publishedAt: number
	/** The publishing host, when the feed names one. */
	host?: string
	/** Keyed by hex pubkey. */
	runtime: Record<string, Runtime>
	/** Null when the feed leaves it out: "Usage not reported". */
	usage: Usage | null
}

export type FeedResult = { feed: StatusFeed | null; stale: boolean }

export const FEED_KEY = 'hive/status.json'
/** One file per host (#86): `hive/status/<host>.json`. */
export const HOST_FEED_PREFIX = 'hive/status/'
export const FEED_STALE_AFTER_S = 10 * 60

const secs = (v: unknown) => (typeof v === 'string' ? Math.floor(Date.parse(v) / 1000) : Number.NaN)

const orNull = (n: number) => (Number.isNaN(n) ? null : n)

const pct = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 100 ? v : null)

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v)

/** The feed, or null for an unknown version or a malformed file. */
export function parseStatusFeed(json: unknown): StatusFeed | null {
	if (!isObject(json) || json['version'] !== 1) return null
	const publishedAt = secs(json['published_at'])
	if (Number.isNaN(publishedAt)) return null
	const runtime: Record<string, Runtime> = {}
	for (const [pubkey, r] of Object.entries(isObject(json['runtime']) ? json['runtime'] : {})) {
		if (!isObject(r) || !['running', 'stopped', 'unknown'].includes(r['state'] as string)) {
			continue
		}
		const since = secs(r['since'])
		if (Number.isNaN(since)) continue
		const entry: Runtime = {
			state: r['state'] as Runtime['state'],
			since,
			lastTurn: orNull(secs(r['last_turn'])),
			model: typeof r['model'] === 'string' ? r['model'] : null,
		}
		const config = parseAgentConfig(r['config'])
		if (config) entry.config = config
		runtime[pubkey] = entry
	}
	const feed: StatusFeed = {
		publishedAt,
		runtime,
		usage: parseUsage(json['usage']),
	}
	const host = json['host']
	if (typeof host === 'string' && host) feed.host = host
	return feed
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null)

function parseAgentConfig(c: unknown): AgentConfig | null {
	if (!isObject(c)) return null
	return {
		runtime: str(c['runtime']),
		model: str(c['model']),
		respondTo: str(c['respond_to']),
		promptHash: str(c['prompt_hash']),
	}
}

function parseUsage(u: unknown): Usage | null {
	if (!isObject(u) || typeof u['five_h'] !== 'number' || typeof u['seven_d'] !== 'number') {
		return null
	}
	return {
		fiveH: u['five_h'],
		sevenD: u['seven_d'],
		paused: u['paused'] === true,
		fiveHResetsAt: orNull(secs(u['five_h_resets_at'])),
		sevenDResetsAt: orNull(secs(u['seven_d_resets_at'])),
		fiveHPauseAt: pct(u['five_h_pause_at']),
		sevenDPauseAt: pct(u['seven_d_pause_at']),
	}
}

export const isStale = (feed: StatusFeed, now: number) =>
	now - feed.publishedAt > FEED_STALE_AFTER_S

// Last good feed, so a failed fetch still shows data, marked stale.
let last: StatusFeed | null = null

/** Missing file or R2 env → not reported; failed fetch → stale. */
export const loadStatusFeed = cache(async (): Promise<FeedResult> => {
	await connection()
	if (sampleMode()) return { feed: sampleFeed(), stale: false }
	return readStatusFeed()
})

/** The feed without a request, for the alerts pass. */
export async function readStatusFeed(): Promise<FeedResult> {
	let env: MediaEnv
	try {
		env = readMediaEnv()
	} catch {
		return { feed: null, stale: false }
	}
	try {
		// S3 API, not the public URL, so an edge-cached copy can't be served.
		const { url, headers } = await r2Client(env).sign(r2Url(env, FEED_KEY))
		last = parseStatusFeed(await fetchWithTimeout(url, { headers, cache: 'no-store' }, 5_000))
		const now = Date.now() / 1000
		return { feed: last, stale: last ? isStale(last, now) : false }
	} catch (err) {
		if (err instanceof HttpError && err.status === 404) {
			// No legacy file: a deployment that publishes per host reads the
			// freshest host file here.
			const fresh = (await readHostFeeds()).toSorted(
				(a, b) => b.feed.publishedAt - a.feed.publishedAt
			)[0]
			last = fresh?.feed ?? null
			return { feed: last, stale: fresh?.stale ?? false }
		}
		return { feed: last, stale: last !== null }
	}
}

const hostOf = (key: string) => key.slice(HOST_FEED_PREFIX.length, -'.json'.length)

/** A host file that won't read is an offline host, not a missing one. */
const unreadable = (key: string): HostFeed => ({
	stale: true,
	feed: { publishedAt: 0, host: hostOf(key), runtime: {}, usage: null },
})

/** Every host's feed, for the drift views (#86). */
export const loadHostFeeds = cache(async (): Promise<HostFeed[]> => {
	await connection()
	if (sampleMode()) return sampleHostFeeds()
	return readHostFeeds()
})

// Last good host feeds, so a failed list or read still shows the hosts.
let lastHosts: HostFeed[] = []

/**
 * Each `hive/status/<host>.json`, parsed. A host with no `host` field takes
 * its file name. A stale file marks the host offline. A missing prefix or R2
 * env is no hosts; a failed list keeps the last answer.
 */
export async function readHostFeeds(): Promise<HostFeed[]> {
	let env: MediaEnv
	try {
		env = readMediaEnv()
	} catch {
		return []
	}
	try {
		const client = r2Client(env)
		const list = r2Url(env)
		list.searchParams.set('list-type', '2')
		list.searchParams.set('prefix', HOST_FEED_PREFIX)
		const signedList = await client.sign(list)
		const { objects } = parseListing(
			await fetchText(signedList.url, {
				headers: signedList.headers,
				cache: 'no-store',
				signal: AbortSignal.timeout(5_000),
			})
		)
		const now = Date.now() / 1000
		const feeds = await Promise.all(
			objects
				.filter((o) => o.key.endsWith('.json'))
				.map(async (o): Promise<HostFeed | null> => {
					try {
						const { url, headers } = await client.sign(r2Url(env, o.key))
						const feed = parseStatusFeed(
							await fetchWithTimeout(url, { headers, cache: 'no-store' }, 5_000)
						)
						if (!feed) return unreadable(o.key)
						feed.host ??= hostOf(o.key)
						return { feed, stale: isStale(feed, now) }
					} catch {
						return unreadable(o.key)
					}
				})
		)
		lastHosts = feeds.filter((f) => f !== null)
	} catch {
		// Keep the last answer, marked stale: we can't tell they are current.
		lastHosts = lastHosts.map((f) => ({ ...f, stale: true }))
	}
	return lastHosts
}

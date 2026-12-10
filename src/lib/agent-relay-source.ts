import 'server-only'

import type { RelayProfile } from './agent-sync'
import { fetchAvatar } from './avatar'
import { type NormalisedAvatar, normaliseAvatar } from './avatar-normalise'
import { readServerEnv, type ServerEnv } from './env'
import { isAttested } from './hive'
import { type NostrEvent, queryRelay } from './relay'

// Where the registry reads relay agents from (#222): the owner-attested kind-0
// profiles. Behind an interface so the link and drift logic tests without a relay.

export type RelayAgent = RelayProfile & { pubkey: string }

export type RelayProfileSource = {
	/** Every owner-attested agent profile on the relay. */
	agents(): Promise<RelayAgent[]>
	/** One agent's profile, or null when the pubkey isn't an attested agent. */
	profile(pubkey: string): Promise<RelayAgent | null>
	/** The agent's relay picture as a normalised avatar, or null when it has none. */
	avatar(pubkey: string): Promise<NormalisedAvatar | null>
}

function toAgent(event: NostrEvent): RelayAgent {
	let meta: Record<string, unknown> = {}
	try {
		meta = JSON.parse(event.content) as Record<string, unknown>
	} catch {}
	const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
	return {
		pubkey: event.pubkey,
		name: text(meta['display_name']) || text(meta['name']),
		about: text(meta['about']),
		picture: text(meta['picture']) || null,
	}
}

function latestAttested(events: NostrEvent[], owner: string): Map<string, NostrEvent> {
	const latest = new Map<string, NostrEvent>()
	for (const e of events) {
		if (e.kind !== 0 || !isAttested(e, owner)) continue
		const old = latest.get(e.pubkey)
		if (!old || old.created_at < e.created_at) latest.set(e.pubkey, e)
	}
	return latest
}

export function relayProfileSource(env: ServerEnv = readServerEnv()): RelayProfileSource {
	const owner = env.buzzOwnerPubkey
	return {
		async agents() {
			if (!owner) return []
			const events = await queryRelay(env, [{ kinds: [0] }])
			return [...latestAttested(events, owner).values()].map(toAgent).filter((a) => a.name)
		},
		async profile(pubkey) {
			if (!owner) return null
			const events = await queryRelay(env, [{ kinds: [0], authors: [pubkey] }])
			const e = latestAttested(events, owner).get(pubkey)
			return e ? toAgent(e) : null
		},
		async avatar(pubkey) {
			const got = await fetchAvatar(env, pubkey)
			if (!got) return null
			try {
				return await normaliseAvatar(Buffer.from(got.body))
			} catch {
				// A picture that can't become an avatar leaves the record without one.
				return null
			}
		},
	}
}

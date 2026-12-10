import 'server-only'

import type { SyncState } from '@/components/agent-sync-card'
import { getBuzzSync } from './agent-buzz-links'
import { relayProfileSource } from './agent-relay-source'

/**
 * The record's Buzz link and drift for a page, or null when the relay can't be
 * read: a page that can't tell says nothing about sync rather than claiming it.
 */
export async function loadSync(hive: string, slug: string): Promise<SyncState | null> {
	try {
		const s = await getBuzzSync(hive, slug, relayProfileSource())
		return { revision: s.revision, link: s.link, relay: s.relay, drift: s.drift, inSync: s.inSync }
	} catch (err) {
		console.error('Agent sync state:', err)
		return null
	}
}

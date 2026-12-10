import {
	applyRelayValues,
	getBuzzSync,
	linkBuzzAgent,
	markBuzzSynced,
	retireBuzzLink,
} from '../../../../../lib/agent-buzz-links'
import { AGENT_SLUG_RE } from '../../../../../lib/agent-record-schema'
import { relayProfileSource } from '../../../../../lib/agent-relay-source'
import { BuzzLinkActionSchema } from '../../../../../lib/agent-sync'
import { RegistryError } from '../../../../../lib/projects'
import { json, ownerReadGuard, registryHive, signedWrite } from '../../../../../lib/registry-route'

// An agent record's Buzz link and drift (#222). GET returns the live link, the
// per-field drift against the relay's current profile, and, while unlinked, the
// picker's relay agents not yet linked. POST is one signed action: link,
// retire, mark_synced or use_relay, against `base_revision`. Owner-only.

type Params = { params: Promise<{ slug: string }> }

export async function GET(_request: Request, { params }: Params) {
	const h = await registryHive()
	if ('response' in h) return h.response
	const denied = await ownerReadGuard()
	if (denied) return denied
	const { slug } = await params
	if (!AGENT_SLUG_RE.test(slug)) return json({ error: 'not found' }, 404)
	try {
		return json(await getBuzzSync(h.hive, slug, relayProfileSource()), 200)
	} catch (err) {
		if (err instanceof RegistryError) return json({ error: err.message }, err.status)
		throw err
	}
}

export async function POST(request: Request, { params }: Params) {
	const { slug } = await params
	if (!AGENT_SLUG_RE.test(slug)) return json({ error: 'not found' }, 404)
	return signedWrite(
		request,
		`/api/agents/${slug}/buzz`,
		BuzzLinkActionSchema,
		(hive, input, event) => {
			const source = relayProfileSource()
			switch (input.action) {
				case 'link':
					return linkBuzzAgent(hive, slug, input, event, source)
				case 'retire':
					return retireBuzzLink(hive, slug, input, event)
				case 'mark_synced':
					return markBuzzSynced(hive, slug, input, event, source)
				case 'use_relay':
					return applyRelayValues(hive, slug, input, event, source)
			}
		}
	)
}

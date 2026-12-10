import { applyImport, ImportBodySchema, previewImport } from '../../../../../lib/agent-import'
import { AGENT_WRITE_MAX_BYTES } from '../../../../../lib/agent-record-schema'
import { relayProfileSource } from '../../../../../lib/agent-relay-source'
import { json, ownerReadGuard, registryHive, signedWrite } from '../../../../../lib/registry-route'

// Repeatable import from a platform (#223). GET previews every platform agent
// as New, Differs, Up to date or held back. POST applies it in one signed
// edit. Read-only toward the platform. Buzz is the only source for now; other
// sources (#199, #201) plug in here. Owner-only.

type Params = { params: Promise<{ platform: string }> }

const sourceFor = (platform: string) => (platform === 'buzz' ? relayProfileSource() : null)

export async function GET(_request: Request, { params }: Params) {
	const h = await registryHive()
	if ('response' in h) return h.response
	const denied = await ownerReadGuard()
	if (denied) return denied
	const source = sourceFor((await params).platform)
	if (!source) return json({ error: 'not found' }, 404)
	return json({ agents: await previewImport(h.hive, source) }, 200)
}

export async function POST(request: Request, { params }: Params) {
	const { platform } = await params
	if (platform !== 'buzz') return json({ error: 'not found' }, 404)
	return signedWrite(
		request,
		`/api/agents/import/${platform}`,
		ImportBodySchema,
		(hive, body, event) => applyImport(hive, body, event, relayProfileSource()),
		{ maxBytes: AGENT_WRITE_MAX_BYTES }
	)
}

import {
	AGENT_SLUG_RE,
	AGENT_WRITE_MAX_BYTES,
	AgentPatchSchema,
} from '../../../../lib/agent-record-schema'
import { applyAgentEdit, getAgent, listAgentRevisions } from '../../../../lib/agent-records'
import { json, ownerReadGuard, registryHive, signedWrite } from '../../../../lib/registry-route'

// One agent (#221). GET returns it, archived or not, with its newest signed
// edits. POST applies a signed edit (fields, or `archived`) against
// `base_revision`; a stale one is a 409. Owner-only both ways.

type Params = { params: Promise<{ slug: string }> }

export async function GET(_request: Request, { params }: Params) {
	const h = await registryHive()
	if ('response' in h) return h.response
	const denied = await ownerReadGuard()
	if (denied) return denied
	const { slug } = await params
	if (!AGENT_SLUG_RE.test(slug)) return json({ error: 'not found' }, 404)
	const agent = await getAgent(h.hive, slug)
	if (!agent) return json({ error: 'not found' }, 404)
	return json({ agent, revisions: await listAgentRevisions(h.hive, slug) }, 200)
}

export async function POST(request: Request, { params }: Params) {
	const { slug } = await params
	if (!AGENT_SLUG_RE.test(slug)) return json({ error: 'not found' }, 404)
	return signedWrite(
		request,
		`/api/agents/${slug}`,
		AgentPatchSchema,
		(hive, patch, event) => applyAgentEdit(hive, slug, patch, event),
		{ maxBytes: AGENT_WRITE_MAX_BYTES }
	)
}

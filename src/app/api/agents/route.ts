import { AGENT_WRITE_MAX_BYTES, NewAgentSchema } from '../../../lib/agent-record-schema'
import { createAgent, listAgents } from '../../../lib/agent-records'
import { json, ownerReadGuard, registryHive, signedWrite } from '../../../lib/registry-route'

// The agent registry (#221). GET lists the hive's agents without their
// instructions, with their linked identities; ?archived=1 includes archived
// ones. POST creates an agent from a signed edit. Owner-only both ways.

export async function GET(request: Request) {
	const h = await registryHive()
	if ('response' in h) return h.response
	const denied = await ownerReadGuard()
	if (denied) return denied
	const archived = new URL(request.url).searchParams.get('archived') === '1'
	return json({ agents: await listAgents(h.hive, { archived }) }, 200)
}

export function POST(request: Request) {
	return signedWrite(
		request,
		'/api/agents',
		NewAgentSchema,
		(hive, input, event) => createAgent(hive, input, event),
		{ maxBytes: AGENT_WRITE_MAX_BYTES }
	)
}

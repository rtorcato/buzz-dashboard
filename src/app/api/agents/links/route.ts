import { AGENT_WRITE_MAX_BYTES, AgentLinkSchema } from '../../../../lib/agent-record-schema'
import { applyAgentLink } from '../../../../lib/agent-records'
import { signedWrite } from '../../../../lib/registry-route'

// Link or unlink an outside agent to a Buzz agent (#207). A signed edit, owner
// only, against the Buzz agent record's `base_revision`; an outside agent that
// is already linked is a 409.

export function POST(request: Request) {
	return signedWrite(
		request,
		'/api/agents/links',
		AgentLinkSchema,
		(hive, input, event) => applyAgentLink(hive, input, event),
		{ maxBytes: AGENT_WRITE_MAX_BYTES }
	)
}

import { z } from 'zod'
import { AGENT_ID_RE, PLATFORM_RE } from '@/lib/event-ingest'
import { listPlatformAgents } from '@/lib/ingest-tokens'
import { json, ownerHive } from '@/lib/platform-token-route'

// The agents that have posted under one platform's token (#208). Owner only.
// The rotate confirm lists them; the onboarding Waiting step polls with
// ?agentId= until that agent's first event arrives.

type Params = { params: Promise<{ platform: string }> }

const AgentIdQuery = z.string().regex(AGENT_ID_RE)

export async function GET(request: Request, { params }: Params) {
	const { platform } = await params
	if (!PLATFORM_RE.test(platform)) return json({ error: 'not found' }, 404)
	const raw = new URL(request.url).searchParams.get('agentId')
	const agentId = raw === null ? undefined : AgentIdQuery.safeParse(raw)
	if (agentId && !agentId.success) return json({ error: 'invalid agentId' }, 400)
	const h = await ownerHive()
	if ('response' in h) return h.response
	return json({ agents: await listPlatformAgents(h.hive, platform, agentId?.data) }, 200)
}

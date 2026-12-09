import { exportJson, exportMarkdown } from '../../../../../lib/agent-export'
import { AGENT_SLUG_RE } from '../../../../../lib/agent-record-schema'
import { getAgent } from '../../../../../lib/agent-records'
import { json, ownerReadGuard, registryHive } from '../../../../../lib/registry-route'

// Export one agent record (#221): GET /api/agents/<slug>/export?format=json|md,
// as a download named <slug>.json or <slug>.md. Owner-only. The body is built
// from an explicit allowlist of fields (agent-export.ts), never the whole row.

type Params = { params: Promise<{ slug: string }> }

const FORMATS = {
	json: { type: 'application/json; charset=utf-8', build: exportJson },
	md: { type: 'text/markdown; charset=utf-8', build: exportMarkdown },
} as const

export async function GET(request: Request, { params }: Params) {
	const h = await registryHive()
	if ('response' in h) return h.response
	const denied = await ownerReadGuard()
	if (denied) return denied
	const { slug } = await params
	if (!AGENT_SLUG_RE.test(slug)) return json({ error: 'not found' }, 404)
	const format = new URL(request.url).searchParams.get('format') ?? 'json'
	if (format !== 'json' && format !== 'md') {
		return json({ error: 'format is json or md' }, 400)
	}
	const agent = await getAgent(h.hive, slug)
	if (!agent) return json({ error: 'not found' }, 404)
	const f = FORMATS[format]
	return new Response(f.build(agent), {
		headers: {
			'content-type': f.type,
			'content-disposition': `attachment; filename="${slug}.${format}"`,
			'cache-control': 'no-store',
			'x-content-type-options': 'nosniff',
		},
	})
}

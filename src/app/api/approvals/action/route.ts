import { ActionError, ActionSchema, githubCaller, runAction } from '@/lib/approval-actions'
import { getOwner } from '@/lib/auth'
import { envList } from '@/lib/github'
import { getConnection } from '@/lib/github-connection'

// One route for every Approvals action (#178). Owner and a GitHub connection
// are both required; the connection's token never leaves the server.
export async function POST(request: Request) {
	// JSON only, so another site cannot post a form here.
	if (!request.headers.get('content-type')?.startsWith('application/json')) {
		return Response.json({ error: 'expected JSON' }, { status: 415 })
	}
	if (!(await getOwner()))
		return Response.json({ error: 'owner sign-in required' }, { status: 403 })
	const connection = await getConnection()
	if (!connection) return Response.json({ error: 'GitHub is not connected' }, { status: 403 })
	let json: unknown
	try {
		json = await request.json()
	} catch {
		return Response.json({ error: 'malformed JSON' }, { status: 400 })
	}
	const parsed = ActionSchema.safeParse(json)
	if (!parsed.success) return Response.json({ error: 'invalid action' }, { status: 400 })
	try {
		await runAction(parsed.data, githubCaller(connection.token), envList('GITHUB_OWNERS'))
		return Response.json({ ok: true })
	} catch (err) {
		if (err instanceof ActionError) {
			return Response.json({ error: err.message }, { status: err.status })
		}
		return Response.json({ error: 'action failed' }, { status: 500 })
	}
}

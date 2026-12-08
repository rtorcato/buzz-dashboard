import { cookies } from 'next/headers'
import { GITHUB_COOKIE } from '@/lib/github-connection'

// Drops the GitHub connection (#178). JSON-only so another site can't trigger it.
export async function POST(request: Request) {
	if (!request.headers.get('content-type')?.startsWith('application/json')) {
		return Response.json({ error: 'expected JSON' }, { status: 415 })
	}
	;(await cookies()).delete(GITHUB_COOKIE)
	return new Response(null, { status: 204 })
}

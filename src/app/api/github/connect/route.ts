import { cookies } from 'next/headers'
import { getOwner, publicOrigin } from '@/lib/auth'
import { authorizeUrl, GITHUB_STATE_COOKIE, newState, oauthApp } from '@/lib/github-connection'
import { cookieOptions } from '../../auth/cookie'

// Step 1 of connecting GitHub (#178): the owner only; redirects to GitHub with
// a single-use state bound to this browser.
export async function GET() {
	const app = oauthApp()
	const origin = publicOrigin()
	if (!app || !origin) return new Response(null, { status: 404 })
	if (!(await getOwner()))
		return Response.json({ error: 'owner sign-in required' }, { status: 403 })
	const { state, cookie, maxAge } = newState(Math.floor(Date.now() / 1000))
	;(await cookies()).set(GITHUB_STATE_COOKIE, cookie, cookieOptions(maxAge))
	return Response.redirect(authorizeUrl(app.id, origin, state), 302)
}

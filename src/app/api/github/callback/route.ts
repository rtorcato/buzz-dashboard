import { timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { getOwner, publicOrigin } from '@/lib/auth'
import {
	CALLBACK_PATH,
	CONNECTION_S,
	cookieState,
	GITHUB_COOKIE,
	GITHUB_STATE_COOKIE,
	loginAllowed,
	oauthApp,
	sealConnection,
} from '@/lib/github-connection'
import { cookieOptions } from '../../auth/cookie'

// Step 2 (#178): GitHub sends the owner back with a code. Checks the state,
// swaps the code for a token at GitHub's fixed URL, confirms the account is one
// of GITHUB_OWNERS, and stores the token in an encrypted httpOnly cookie.
const done = (origin: string, result: string) =>
	Response.redirect(`${origin}/approvals?github=${result}`, 302)

const GH = { 'User-Agent': 'buzz-dashboard', Accept: 'application/json' }

export async function GET(request: Request) {
	const app = oauthApp()
	const origin = publicOrigin()
	if (!app || !origin) return new Response(null, { status: 404 })
	if (!(await getOwner()))
		return Response.json({ error: 'owner sign-in required' }, { status: 403 })
	const jar = await cookies()
	const now = Math.floor(Date.now() / 1000)
	const want = cookieState(jar.get(GITHUB_STATE_COOKIE)?.value, now)
	jar.delete(GITHUB_STATE_COOKIE)
	const url = new URL(request.url)
	const got = url.searchParams.get('state') ?? ''
	const code = url.searchParams.get('code')
	if (!want || !code || Buffer.byteLength(got) !== Buffer.byteLength(want)) {
		return done(origin, 'failed')
	}
	if (!timingSafeEqual(Buffer.from(got), Buffer.from(want))) return done(origin, 'failed')
	try {
		const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
			method: 'POST',
			headers: { ...GH, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				client_id: app.id,
				client_secret: app.secret,
				code,
				redirect_uri: `${origin}${CALLBACK_PATH}`,
			}),
			cache: 'no-store',
			signal: AbortSignal.timeout(10_000),
		})
		const token = ((await tokenRes.json()) as { access_token?: string }).access_token
		if (!tokenRes.ok || !token) return done(origin, 'failed')
		const userRes = await fetch('https://api.github.com/user', {
			headers: { ...GH, Authorization: `Bearer ${token}` },
			cache: 'no-store',
			signal: AbortSignal.timeout(10_000),
		})
		const login = ((await userRes.json()) as { login?: string }).login
		if (!userRes.ok || !login) return done(origin, 'failed')
		// Someone else's account must never become the owner's actor.
		if (!loginAllowed(login)) return done(origin, 'wrong-account')
		jar.set(GITHUB_COOKIE, sealConnection({ token, login }, now), cookieOptions(CONNECTION_S))
		return done(origin, 'connected')
	} catch {
		return done(origin, 'failed')
	}
}

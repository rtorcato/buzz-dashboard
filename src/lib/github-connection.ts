import 'server-only'

import { randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { decryptSecret, encryptSecret, getOwner, publicOrigin, seal, unseal } from './auth'

// The owner's GitHub connection (#178). The Approvals actions run as the
// owner's own GitHub account, never the read token or the bot, so the owner
// signs in with a GitHub OAuth App. Nothing is stored server-side: the access
// token lives in an httpOnly cookie, encrypted with a key derived from
// BUZZ_PRIVATE_KEY, so a dropped cookie or a rotated key just disconnects.
// This module only connects; the actions that use the token are a later PR.

export const GITHUB_COOKIE = 'hive_github'
export const GITHUB_STATE_COOKIE = 'hive_github_state'
export const CALLBACK_PATH = '/api/github/callback'
const STATE_S = 10 * 60
export const CONNECTION_S = 30 * 86_400
// `repo` is the narrowest OAuth scope that can approve a deployment on a
// private repo. The server only ever calls the endpoints the Approvals page
// lists (never merges, milestones or settings).
export const SCOPE = 'repo'

export type GitHubConnection = { token: string; login: string }

type Env = Record<string, string | undefined>

/** The OAuth App's id and secret, or null while it isn't configured. */
export function oauthApp(env: Env = process.env) {
	const id = env['GITHUB_OAUTH_CLIENT_ID']
	const secret = env['GITHUB_OAUTH_CLIENT_SECRET']
	return id && secret ? { id, secret } : null
}

/** The GitHub authorize URL for a fresh `state`. The redirect is pinned to the public origin. */
export function authorizeUrl(clientId: string, origin: string, state: string): string {
	const u = new URL('https://github.com/login/oauth/authorize')
	u.searchParams.set('client_id', clientId)
	u.searchParams.set('redirect_uri', `${origin}${CALLBACK_PATH}`)
	u.searchParams.set('scope', SCOPE)
	u.searchParams.set('state', state)
	u.searchParams.set('allow_signup', 'false')
	return u.toString()
}

/** A fresh state and its sealed cookie value. */
export function newState(now: number) {
	const state = randomBytes(24).toString('hex')
	return { state, cookie: seal({ typ: 'gh-state', state }, STATE_S, now), maxAge: STATE_S }
}

/** The state in a sealed state cookie, or null. */
export function cookieState(value: string | undefined, now: number): string | null {
	const p = unseal(value, now)
	return p?.['typ'] === 'gh-state' && typeof p['state'] === 'string' ? p['state'] : null
}

/** Only the owner's own account may connect: the login must be in GITHUB_OWNERS. */
export const loginAllowed = (login: string, env: Env = process.env) => {
	const owners = (env['GITHUB_OWNERS'] ?? '').split(/[\s,]+/).filter(Boolean)
	return owners.some((o) => o.toLowerCase() === login.toLowerCase())
}

export const sealConnection = (c: GitHubConnection, now: number): string =>
	encryptSecret(JSON.stringify({ ...c, exp: now + CONNECTION_S }))

export function openConnection(value: string | undefined, now: number): GitHubConnection | null {
	const plain = value ? decryptSecret(value) : null
	if (!plain) return null
	try {
		const p = JSON.parse(plain)
		return typeof p.token === 'string' &&
			typeof p.login === 'string' &&
			typeof p.exp === 'number' &&
			p.exp > now
			? { token: p.token, login: p.login }
			: null
	} catch {
		return null
	}
}

/** The connection for this request: only for the signed-in owner. */
export async function getConnection(): Promise<GitHubConnection | null> {
	if (!(await getOwner())) return null
	const jar = await cookies()
	return openConnection(jar.get(GITHUB_COOKIE)?.value, Math.floor(Date.now() / 1000))
}

export const connectConfigured = () => Boolean(oauthApp() && publicOrigin())

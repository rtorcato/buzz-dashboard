import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: async () => ({}), headers: async () => ({}) }))
vi.stubEnv('BUZZ_PRIVATE_KEY', 'test-key')
vi.stubEnv('BUZZ_RELAY_URL', 'wss://relay.example')

const {
	authorizeUrl,
	cookieState,
	loginAllowed,
	newState,
	oauthApp,
	openConnection,
	sealConnection,
} = await import('./github-connection')

const NOW = 1_800_000_000

describe('github connection', () => {
	it('needs both OAuth vars', () => {
		expect(oauthApp({})).toBeNull()
		expect(oauthApp({ GITHUB_OAUTH_CLIENT_ID: 'a' })).toBeNull()
		expect(oauthApp({ GITHUB_OAUTH_CLIENT_ID: 'a', GITHUB_OAUTH_CLIENT_SECRET: 'b' })).toEqual({
			id: 'a',
			secret: 'b',
		})
	})
	it('pins the redirect to the public origin', () => {
		const u = new URL(authorizeUrl('cid', 'https://hive.example', 's1'))
		expect(u.origin).toBe('https://github.com')
		expect(u.searchParams.get('redirect_uri')).toBe('https://hive.example/api/github/callback')
		expect(u.searchParams.get('state')).toBe('s1')
		expect(u.searchParams.get('scope')).toBe('repo')
	})
	it('round-trips state and rejects forged or expired values', () => {
		const s = newState(NOW)
		expect(cookieState(s.cookie, NOW + 1)).toBe(s.state)
		expect(cookieState(s.cookie, NOW + 11 * 60)).toBeNull()
		expect(cookieState(`${s.cookie}x`, NOW)).toBeNull()
		expect(cookieState(undefined, NOW)).toBeNull()
	})
	it('seals the token and expires it', () => {
		const v = sealConnection({ token: 'gho_x', login: 'octo' }, NOW)
		expect(v).not.toContain('gho_x')
		expect(openConnection(v, NOW + 10)).toEqual({ token: 'gho_x', login: 'octo' })
		expect(openConnection(v, NOW + 31 * 86_400)).toBeNull()
		expect(openConnection(`${v}x`, NOW)).toBeNull()
		expect(openConnection(undefined, NOW)).toBeNull()
	})
	it('only lets a watched owner connect', () => {
		const env = { GITHUB_OWNERS: 'Octo, acme' }
		expect(loginAllowed('octo', env)).toBe(true)
		expect(loginAllowed('mallory', env)).toBe(false)
		expect(loginAllowed('octo', {})).toBe(false)
	})
})

import { describe, expect, it, vi } from 'vitest'
import {
	checkEndpoint,
	destinationOf,
	ItemRefSchema,
	isBlockedIp,
	keyHint,
	redactTokens,
} from './ai-config'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({}))
vi.stubEnv('BUZZ_PRIVATE_KEY', 'test-key')

describe('isBlockedIp', () => {
	it.each([
		'169.254.169.254',
		'169.254.0.1',
		'100.100.100.200',
		'192.0.0.192',
		'0.0.0.0',
		'fe80::1',
		'fd00:ec2::254',
		'::ffff:169.254.169.254',
		'::ffff:a9fe:a9fe',
		'ff02::1',
		'::',
	])('blocks %s', (ip) => expect(isBlockedIp(ip)).toBe(true))
	it.each(['127.0.0.1', '::1', '192.168.1.20', '10.0.0.5', '93.184.216.34', '2606:4700::1111'])(
		'allows %s (a local Ollama or a public host)',
		(ip) => expect(isBlockedIp(ip)).toBe(false)
	)
})

describe('checkEndpoint', () => {
	it('pins Anthropic and OpenAI to their fixed URLs whatever is typed', () => {
		expect(checkEndpoint('anthropic', 'https://evil.example')).toEqual({
			ok: true,
			url: 'https://api.anthropic.com',
		})
		expect(checkEndpoint('openai', null)).toEqual({ ok: true, url: 'https://api.openai.com' })
	})
	it('needs https for a compatible endpoint, but lets Ollama use http', () => {
		expect(checkEndpoint('compatible', 'http://api.example.com/v1').ok).toBe(false)
		expect(checkEndpoint('compatible', 'https://api.example.com/v1/')).toEqual({
			ok: true,
			url: 'https://api.example.com/v1',
		})
		expect(checkEndpoint('ollama', 'http://localhost:11434')).toEqual({
			ok: true,
			url: 'http://localhost:11434',
		})
	})
	it('refuses metadata and link-local hosts, credentials, queries and other schemes', () => {
		for (const u of [
			'https://169.254.169.254/latest',
			'http://169.254.169.254',
			'https://metadata.google.internal',
			'https://[fe80::1]/',
			'https://user:pw@api.example.com',
			'https://api.example.com/?x=1',
			'https://api.example.com/#x',
			'ftp://api.example.com',
			'not a url',
			'',
		]) {
			expect(checkEndpoint('compatible', u).ok, u).toBe(false)
			expect(checkEndpoint('ollama', u).ok, u).toBe(false)
		}
	})
})

describe('redactTokens', () => {
	it('removes token-shaped strings', () => {
		const text = `a ghp_${'a'.repeat(30)} b sk-${'x'.repeat(24)} c github_pat_${'1'.repeat(30)}`
		const out = redactTokens(text)
		expect(out).not.toMatch(/ghp_|sk-x|github_pat_/)
		expect(out.match(/\[redacted\]/g)).toHaveLength(3)
	})
	it('removes a private key block', () => {
		expect(
			redactTokens(
				'x -----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY----- y'
			)
		).toBe('x [redacted] y')
	})
	it('leaves ordinary text', () => {
		expect(redactTokens('fix(ask): keep the sk- prefix rule')).toBe(
			'fix(ask): keep the sk- prefix rule'
		)
	})
})

describe('the rest', () => {
	it('keeps at most 4 characters of a key', () => {
		expect(keyHint('sk-ant-abcdef1234 ')).toBe('1234')
		expect(keyHint('ab')).toBe('ab')
	})
	it('says where the prompt goes', () => {
		expect(destinationOf('ollama', 'http://localhost:11434')).toBe('stays on this server')
		expect(destinationOf('anthropic', null)).toBe('goes to Anthropic')
		expect(destinationOf('compatible', 'https://api.example.com/v1')).toBe(
			'goes to api.example.com'
		)
	})
	it('accepts only owner/repo item references', () => {
		expect(ItemRefSchema.safeParse({ repo: 'a/b', number: 3, kind: 'pr' }).success).toBe(true)
		expect(ItemRefSchema.safeParse({ repo: 'a b/c', number: 3, kind: 'pr' }).success).toBe(false)
		expect(ItemRefSchema.safeParse({ repo: 'a/b', number: 3, kind: 'x' }).success).toBe(false)
	})
})

describe('AI key encryption', () => {
	it('round-trips under its own context and is unreadable under the stored-secret one', async () => {
		const { aiKey, decryptSecret, encryptSecret } = await import('./auth')
		const sealed = encryptSecret('sk-live-1234', aiKey())
		expect(sealed).not.toContain('sk-live')
		expect(decryptSecret(sealed, aiKey())).toBe('sk-live-1234')
		expect(decryptSecret(sealed)).toBeNull()
		expect(decryptSecret(encryptSecret('x'), aiKey())).toBeNull()
		expect(decryptSecret(sealed, aiKey('another-key'))).toBeNull()
	})
})

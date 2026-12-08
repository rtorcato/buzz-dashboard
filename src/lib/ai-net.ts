import 'server-only'

import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import { Readable } from 'node:stream'
import { isBlockedIp } from './ai-config'

// Every call to a provider (#246). Redirects are never followed. A custom
// endpoint is resolved once, every address is checked, and the request goes to
// the address that was checked (DNS rebinding can't swap it afterwards).

export class AiNetError extends Error {}

/** fetch for the fixed Anthropic and OpenAI URLs: no redirects. */
export const fixedFetch: typeof fetch = (input, init) =>
	fetch(input, { ...init, redirect: 'error' })

/** The address to connect to for `host`, or throws if any resolves somewhere blocked. */
export async function checkedAddress(host: string): Promise<{ address: string; family: 4 | 6 }> {
	const bare = host.replace(/^\[|\]$/g, '')
	const literal = isIP(bare)
	if (literal) {
		if (isBlockedIp(bare)) throw new AiNetError('That address is not allowed.')
		return { address: bare, family: literal as 4 | 6 }
	}
	const found = await lookup(bare, { all: true, verbatim: true })
	if (found.length === 0 || found.some((a) => isBlockedIp(a.address))) {
		throw new AiNetError('That address is not allowed.')
	}
	const first = found[0]
	if (!first) throw new AiNetError('The host did not resolve.')
	return { address: first.address, family: first.family as 4 | 6 }
}

const bodyOf = (b: BodyInit | null | undefined): string | Buffer | undefined => {
	if (b == null) return undefined
	if (typeof b === 'string') return b
	if (b instanceof Uint8Array) return Buffer.from(b)
	throw new AiNetError('Unsupported request body.')
}

/** fetch for a custom endpoint: pinned to the checked address, never redirected. */
export const pinnedFetch: typeof fetch = async (input, init) => {
	const url = new URL(
		typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
	)
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		throw new AiNetError('Unsupported URL.')
	}
	const { address, family } = await checkedAddress(url.hostname)
	const headers: Record<string, string> = {}
	new Headers(init?.headers).forEach((v, k) => {
		headers[k] = v
	})
	const mod = url.protocol === 'https:' ? https : http
	return new Promise<Response>((resolve, reject) => {
		const req = mod.request(
			{
				protocol: url.protocol,
				hostname: url.hostname.replace(/^\[|\]$/g, ''),
				port: url.port || undefined,
				path: `${url.pathname}${url.search}`,
				method: init?.method ?? 'GET',
				headers,
				// The connection goes to the address that was checked.
				lookup: (_h, _o, cb) =>
					(cb as (e: null, a: string, f: number) => void)(null, address, family),
				servername: isIP(url.hostname) ? undefined : url.hostname,
				signal: init?.signal ?? undefined,
			},
			(res) => {
				const status = res.statusCode ?? 502
				if (status >= 300 && status < 400) {
					res.destroy()
					reject(new AiNetError('The endpoint tried to redirect.'))
					return
				}
				const h = new Headers()
				for (const [k, v] of Object.entries(res.headers)) {
					if (v !== undefined) h.set(k, Array.isArray(v) ? v.join(', ') : v)
				}
				const nullBody = status === 204 || status === 205 || status === 304
				resolve(
					new Response(
						nullBody ? null : (Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>),
						{ status, headers: h }
					)
				)
			}
		)
		req.on('error', reject)
		const body = bodyOf(init?.body)
		if (body !== undefined) req.write(body)
		req.end()
	})
}

/** The fetch for an AI of this kind. */
export const fetchFor = (kind: string): typeof fetch =>
	kind === 'ollama' || kind === 'compatible' ? pinnedFetch : fixedFetch

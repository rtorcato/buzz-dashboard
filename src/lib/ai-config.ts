import { z } from 'zod'

// Your AI (#246), the pure rules: what an AI is, which endpoints are allowed,
// and what may reach the browser. No network and no secrets in here.

export const AI_KINDS = ['anthropic', 'openai', 'ollama', 'compatible'] as const
export type AiKind = (typeof AI_KINDS)[number]

export const KIND_LABEL: Record<AiKind, string> = {
	anthropic: 'Anthropic',
	openai: 'OpenAI',
	ollama: 'Ollama',
	compatible: 'OpenAI-compatible',
}

/** Anthropic and OpenAI go to a fixed base URL; the owner can't point them elsewhere. */
export const FIXED_URL: Partial<Record<AiKind, string>> = {
	anthropic: 'https://api.anthropic.com',
	openai: 'https://api.openai.com',
}

export const MAX_AIS = 8
export const MAX_NAME = 40
export const MAX_QUESTION = 4000
export const MAX_MESSAGES = 20
export const MAX_BODY_BYTES = 64_000
export const MAX_OUTPUT_TOKENS = 1500
export const MAX_DIFF_CHARS = 60_000
export const CONTEXT_COMMENTS = 20

/** The record as stored. `secret` is the encrypted key; it never leaves the server. */
export const StoredAiSchema = z.object({
	id: z.string().min(1).max(40),
	name: z.string().min(1).max(MAX_NAME),
	kind: z.enum(AI_KINDS),
	baseUrl: z.string().max(500).nullable(),
	model: z.string().min(1).max(200),
	/** At most 4 characters of the key, saved when it was entered. */
	hint: z.string().max(4),
	secret: z.string().nullable(),
	canSeeDiffs: z.boolean(),
})
export type StoredAi = z.infer<typeof StoredAiSchema>

export const StoredAisSchema = z.object({
	ais: z.array(StoredAiSchema).max(MAX_AIS),
	defaultId: z.string().nullable(),
})
export type StoredAis = z.infer<typeof StoredAisSchema>
export const EMPTY_AIS: StoredAis = { ais: [], defaultId: null }

/** What the browser gets for one AI: never the key, only its hint. */
export type PublicAi = {
	id: string
	name: string
	kind: AiKind
	baseUrl: string | null
	model: string
	hint: string
	canSeeDiffs: boolean
	isDefault: boolean
	/** The stored key can't be read (BUZZ_PRIVATE_KEY changed): enter it again. */
	rekey: boolean
	/** Where the item text goes, for the "Private to you" line. */
	destination: string
}

export const needsKey = (kind: AiKind) => kind !== 'ollama'

/** The key's last (at most) 4 characters. */
export const keyHint = (key: string) => key.trim().slice(-4)

/** Where the prompt goes, in words. A local model stays on this server's side. */
export function destinationOf(kind: AiKind, baseUrl: string | null): string {
	if (kind === 'ollama') return 'stays on this server'
	if (kind === 'compatible') {
		try {
			return `goes to ${new URL(baseUrl ?? '').host}`
		} catch {
			return 'goes to your endpoint'
		}
	}
	return `goes to ${KIND_LABEL[kind]}`
}

// Not node:net: this file is imported by client components, and the browser
// bundle can't take Node built-ins.
const V4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/
const isIP = (s: string): 0 | 4 | 6 =>
	V4.test(s) ? 4 : s.includes(':') && /^[0-9a-f:.]+$/i.test(s) ? 6 : 0

/** Link-local and cloud-metadata addresses, which a custom endpoint may never reach. */
export function isBlockedIp(ip: string): boolean {
	let a = ip.toLowerCase().replace(/^\[|\]$/g, '')
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a)
	if (mapped?.[1]) a = mapped[1]
	// ::ffff:a9fe:a9fe style, the hex form of a mapped IPv4.
	const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a)
	if (hex?.[1] && hex[2]) {
		const hi = Number.parseInt(hex[1], 16)
		const lo = Number.parseInt(hex[2], 16)
		a = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`
	}
	const v = isIP(a)
	if (v === 4) {
		const [o1 = 0, o2 = 0] = a.split('.').map(Number)
		return (
			o1 === 0 ||
			(o1 === 169 && o2 === 254) ||
			a === '100.100.100.200' ||
			a === '192.0.0.192' ||
			o1 >= 224
		)
	}
	if (v === 6) {
		return a === '::' || /^fe[89ab]/.test(a) || a.startsWith('ff') || a === 'fd00:ec2::254'
	}
	return true
}

const METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata', 'instance-data'])

export type EndpointCheck = { ok: true; url: string } | { ok: false; reason: string }

/**
 * The base URL an AI may use. Anthropic and OpenAI get their fixed URL;
 * a compatible endpoint must be https; Ollama may be http. Userinfo, query
 * and fragment are refused, and a literal blocked IP or metadata name fails
 * here. A name that resolves to a blocked address is caught at connect time.
 */
export function checkEndpoint(kind: AiKind, raw: string | null | undefined): EndpointCheck {
	const fixed = FIXED_URL[kind]
	if (fixed) return { ok: true, url: fixed }
	let u: URL
	try {
		u = new URL((raw ?? '').trim())
	} catch {
		return { ok: false, reason: 'Enter the endpoint as a full URL.' }
	}
	if (u.protocol !== 'https:' && !(kind === 'ollama' && u.protocol === 'http:')) {
		return {
			ok: false,
			reason: kind === 'ollama' ? 'Use an http or https URL.' : 'Use an https URL.',
		}
	}
	if (u.username || u.password || u.search || u.hash) {
		return { ok: false, reason: 'Leave credentials, query and fragment out of the URL.' }
	}
	const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase()
	if (METADATA_HOSTS.has(host) || (isIP(host) && isBlockedIp(host))) {
		return { ok: false, reason: 'That address is not allowed.' }
	}
	return { ok: true, url: `${u.origin}${u.pathname.replace(/\/+$/, '')}` }
}

/** Token-shaped strings, replaced before text leaves for a provider. */
const TOKEN_PATTERNS = [
	/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
	/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
	/\bsk-[A-Za-z0-9_-]{16,}\b/g,
	/\bnsec1[02-9ac-hj-np-z]{40,}\b/g,
	/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
	/\bAKIA[0-9A-Z]{16}\b/g,
	/\bnpm_[A-Za-z0-9]{30,}\b/g,
	/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
	/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
]

export function redactTokens(text: string): string {
	return TOKEN_PATTERNS.reduce((t, re) => t.replace(re, '[redacted]'), text)
}

export const AiInputSchema = z.object({
	name: z.string().trim().min(1).max(MAX_NAME),
	kind: z.enum(AI_KINDS),
	baseUrl: z.string().trim().max(500).nullable().default(null),
	model: z.string().trim().min(1).max(200),
	canSeeDiffs: z.boolean().default(false),
})

/** An item reference: all the browser ever sends about the item. */
export const ItemRefSchema = z.object({
	repo: z.string().regex(/^[\w.-]{1,100}\/[\w.-]{1,100}$/),
	number: z.number().int().positive().max(10_000_000),
	kind: z.enum(['issue', 'pr', 'release', 'gate']),
})
export type ItemRef = z.infer<typeof ItemRefSchema>

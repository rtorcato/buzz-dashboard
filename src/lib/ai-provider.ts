import 'server-only'

import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import type { LanguageModel } from 'ai'
import { type AiKind, checkEndpoint, FIXED_URL, needsKey } from './ai-config'
import { AiNetError, fetchFor } from './ai-net'

// Your AI (#246): talking to the provider. Raw provider error bodies are never
// passed on; callers get one of the fixed messages below.

export type ProviderResult<T> = { ok: true; value: T } | { ok: false; error: string }

const MAX_LIST_BYTES = 1_000_000

const base = (kind: AiKind, baseUrl: string | null) => {
	const ep = checkEndpoint(kind, baseUrl)
	return ep.ok ? ep.url : null
}

/** The OpenAI-style API root: fixed for OpenAI, `<url>` or `<url>/v1` for Ollama. */
const apiRoot = (kind: AiKind, url: string) =>
	kind === 'ollama' ? `${url}/v1` : kind === 'openai' ? `${url}/v1` : url

export function languageModel(
	ai: { kind: AiKind; baseUrl: string | null; model: string },
	key: string | null
): LanguageModel {
	const url = base(ai.kind, ai.baseUrl)
	if (!url) throw new AiNetError('The endpoint is not allowed.')
	const fetch = fetchFor(ai.kind)
	if (ai.kind === 'anthropic') {
		return createAnthropic({ apiKey: key ?? '', baseURL: `${FIXED_URL.anthropic}/v1`, fetch })(
			ai.model
		)
	}
	return createOpenAI({ apiKey: key ?? 'none', baseURL: apiRoot(ai.kind, url), fetch }).chat(
		ai.model
	)
}

function message(status: number): string {
	if (status === 401 || status === 403) return 'The provider refused the key.'
	if (status === 404) return 'The provider has no such endpoint. Check the URL.'
	if (status === 429) return 'The provider is rate limiting. Try again shortly.'
	return `The provider answered HTTP ${status}.`
}

/** The model ids the key can use: also the "Working / Not reachable" check. */
export async function listModels(
	kind: AiKind,
	baseUrl: string | null,
	key: string | null
): Promise<ProviderResult<string[]>> {
	const url = base(kind, baseUrl)
	if (!url) return { ok: false, error: 'The endpoint is not allowed.' }
	if (needsKey(kind) && !key) return { ok: false, error: 'Enter the key.' }
	const path =
		kind === 'anthropic'
			? `${url}/v1/models?limit=100`
			: kind === 'openai'
				? `${url}/v1/models`
				: kind === 'ollama'
					? `${url}/api/tags`
					: `${url}/models`
	const headers: Record<string, string> =
		kind === 'anthropic'
			? { 'x-api-key': key ?? '', 'anthropic-version': '2023-06-01' }
			: key
				? { Authorization: `Bearer ${key}` }
				: {}
	try {
		const res = await fetchFor(kind)(path, {
			headers: { ...headers, Accept: 'application/json' },
			signal: AbortSignal.timeout(10_000),
		})
		if (!res.ok) {
			await res.body?.cancel().catch(() => {})
			return { ok: false, error: message(res.status) }
		}
		const text = (await res.text()).slice(0, MAX_LIST_BYTES)
		const json = JSON.parse(text) as { data?: { id?: unknown }[]; models?: { name?: unknown }[] }
		const ids = [
			...(json.data ?? []).map((m) => m.id),
			...(json.models ?? []).map((m) => m.name),
		].filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 200)
		return { ok: true, value: [...new Set(ids)].sort() }
	} catch (err) {
		// Only our own fixed messages; the cause stays in the server log, without the key.
		console.warn('AI provider check failed:', err instanceof Error ? err.name : 'error')
		return {
			ok: false,
			error: err instanceof AiNetError ? err.message : 'The provider could not be reached.',
		}
	}
}

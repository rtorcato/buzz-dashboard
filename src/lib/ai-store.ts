import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import {
	AiInputSchema,
	checkEndpoint,
	destinationOf,
	EMPTY_AIS,
	keyHint,
	MAX_AIS,
	needsKey,
	type PublicAi,
	type StoredAi,
	type StoredAis,
	StoredAisSchema,
} from './ai-config'
import { aiKey, decryptSecret, encryptSecret, type Owner } from './auth'
import { getSetting, historyEnabled, updateSetting } from './history'

// Your AI (#246): each owner's AIs, with the provider key encrypted by the
// existing encryptSecret under its own derive context (ai-key:v1), in the
// settings table. No plaintext fallback: without the database nothing is kept.

export class AiInputError extends Error {}

export const aiStoreAvailable = () => historyEnabled() && Boolean(process.env['BUZZ_PRIVATE_KEY'])

const settingKey = (owner: Owner) => {
	const id = owner.via === 'nostr' ? owner.pubkey : `proxy:${owner.user}`
	return `ai:${createHash('sha256').update(id).digest('hex').slice(0, 32)}`
}

async function read(owner: Owner): Promise<StoredAis> {
	const raw = await getSetting(settingKey(owner))
	if (raw === null) return EMPTY_AIS
	// Throw rather than start empty: the next save would wipe the AIs.
	return StoredAisSchema.parse(raw)
}

/** The key of one AI, or null when it has none or can't be read. */
export function openKey(ai: StoredAi): string | null {
	return ai.secret ? decryptSecret(ai.secret, aiKey()) : null
}

export const toPublic = (ais: StoredAis): PublicAi[] =>
	ais.ais.map((a) => ({
		id: a.id,
		name: a.name,
		kind: a.kind,
		baseUrl: a.baseUrl,
		model: a.model,
		hint: a.hint,
		canSeeDiffs: a.canSeeDiffs,
		isDefault: a.id === ais.defaultId,
		rekey: needsKey(a.kind) && openKey(a) === null,
		destination: destinationOf(a.kind, a.baseUrl),
	}))

export async function loadAis(owner: Owner): Promise<StoredAis> {
	return aiStoreAvailable() ? read(owner) : EMPTY_AIS
}

export async function loadAi(owner: Owner, id: string): Promise<StoredAi | null> {
	return (await loadAis(owner)).ais.find((a) => a.id === id) ?? null
}

type Change = (current: StoredAis) => StoredAis

async function change(owner: Owner, fn: Change): Promise<StoredAis> {
	if (!aiStoreAvailable())
		throw new AiInputError('Keys can’t be stored here. Set DATABASE_URL and BUZZ_PRIVATE_KEY.')
	const next = await updateSetting(settingKey(owner), (raw) =>
		fn(raw === null ? EMPTY_AIS : StoredAisSchema.parse(raw))
	)
	return StoredAisSchema.parse(next)
}

const sealKey = (key: string) => encryptSecret(key.trim(), aiKey())

export async function addAi(owner: Owner, input: unknown, key: string): Promise<StoredAis> {
	const v = AiInputSchema.safeParse(input)
	if (!v.success) throw new AiInputError('Check the name and model.')
	const ep = checkEndpoint(v.data.kind, v.data.baseUrl)
	if (!ep.ok) throw new AiInputError(ep.reason)
	if (needsKey(v.data.kind) && !key.trim()) throw new AiInputError('Enter the key.')
	const ai: StoredAi = {
		id: randomBytes(9).toString('hex'),
		...v.data,
		baseUrl: v.data.kind === 'anthropic' || v.data.kind === 'openai' ? null : ep.url,
		hint: keyHint(key),
		secret: key.trim() ? sealKey(key) : null,
	}
	return change(owner, (cur) => {
		if (cur.ais.length >= MAX_AIS) throw new AiInputError(`At most ${MAX_AIS} AIs.`)
		return { ais: [...cur.ais, ai], defaultId: cur.defaultId ?? ai.id }
	})
}

export type AiPatch = {
	name?: string
	model?: string
	canSeeDiffs?: boolean
	kind?: StoredAi['kind']
	baseUrl?: string | null
	key?: string
}

/** Changing the kind or base URL needs the key typed again, so the stored one can't be sent elsewhere. */
export async function updateAi(owner: Owner, id: string, patch: AiPatch): Promise<StoredAis> {
	return change(owner, (cur) => {
		const old = cur.ais.find((a) => a.id === id)
		if (!old) throw new AiInputError('No such AI.')
		const kind = patch.kind ?? old.kind
		const rawUrl = patch.baseUrl === undefined ? old.baseUrl : patch.baseUrl
		const ep = checkEndpoint(kind, rawUrl)
		if (!ep.ok) throw new AiInputError(ep.reason)
		const baseUrl = kind === 'anthropic' || kind === 'openai' ? null : ep.url
		const moved = kind !== old.kind || baseUrl !== old.baseUrl
		const key = patch.key?.trim()
		if (moved && needsKey(kind) && !key)
			throw new AiInputError('Enter the key again to change the endpoint.')
		const next: StoredAi = {
			...old,
			kind,
			baseUrl,
			name: (patch.name ?? old.name).trim().slice(0, 40) || old.name,
			model: (patch.model ?? old.model).trim() || old.model,
			canSeeDiffs: patch.canSeeDiffs ?? old.canSeeDiffs,
			// A moved endpoint never keeps the old key, even for a keyless kind.
			...(key
				? { secret: sealKey(key), hint: keyHint(key) }
				: moved
					? { secret: null, hint: '' }
					: {}),
		}
		return { ...cur, ais: cur.ais.map((a) => (a.id === id ? next : a)) }
	})
}

export async function removeAi(owner: Owner, id: string): Promise<StoredAis> {
	return change(owner, (cur) => {
		const ais = cur.ais.filter((a) => a.id !== id)
		return { ais, defaultId: cur.defaultId === id ? (ais[0]?.id ?? null) : cur.defaultId }
	})
}

export async function setDefaultAi(owner: Owner, id: string): Promise<StoredAis> {
	return change(owner, (cur) => {
		if (!cur.ais.some((a) => a.id === id)) throw new AiInputError('No such AI.')
		return { ...cur, defaultId: id }
	})
}

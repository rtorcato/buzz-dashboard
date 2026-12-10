import { describe, expect, it } from 'vitest'
import { BuzzLinkActionSchema, matchHint, profileDrift, syncedSnapshot } from './agent-sync'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const relay = { name: 'Prime', about: 'Lead', picture: 'https://r/x.png' }
const rec = { name: 'Prime', about: 'Lead', avatarSha256: A }
const synced = { name: 'Prime', about: 'Lead', picture_url: 'https://r/x.png', avatar_sha256: A }

describe('profileDrift', () => {
	it('is empty when everything matches', () => {
		expect(profileDrift(rec, synced, relay)).toEqual([])
	})
	it('ignores surrounding whitespace and a null About against an empty one', () => {
		expect(
			profileDrift({ ...rec, about: null }, synced, { ...relay, name: ' Prime ', about: '' })
		).toEqual([])
	})
	it('detects name', () => {
		expect(profileDrift({ ...rec, name: 'Optimus' }, synced, relay)).toEqual([
			{ field: 'name', record: 'Optimus', relay: 'Prime' },
		])
	})
	it('detects about', () => {
		expect(profileDrift({ ...rec, about: 'New' }, synced, relay).map((d) => d.field)).toEqual([
			'about',
		])
	})
	it('detects a relay picture URL that moved since the last sync', () => {
		expect(
			profileDrift(rec, synced, { ...relay, picture: 'https://r/y.png' }).map((d) => d.field)
		).toEqual(['picture'])
	})
	it('detects an avatar changed in the dashboard since the last sync', () => {
		expect(profileDrift({ ...rec, avatarSha256: B }, synced, relay).map((d) => d.field)).toEqual([
			'picture',
		])
	})
	it('treats no picture on either side as in sync', () => {
		expect(
			profileDrift(
				{ ...rec, avatarSha256: null },
				{ name: 'Prime', avatar_sha256: null },
				{
					...relay,
					picture: null,
				}
			)
		).toEqual([])
	})
	it('flags a never-synced link that has a picture', () => {
		expect(profileDrift(rec, null, relay).map((d) => d.field)).toEqual(['picture'])
	})
})

describe('syncedSnapshot / matchHint', () => {
	it('keeps the picture URL only when there is one', () => {
		expect(syncedSnapshot({ ...relay, picture: null }, null)).toEqual({
			name: 'Prime',
			about: 'Lead',
			avatar_sha256: null,
		})
	})
	it('hints on a case-insensitive name and a matching picture hash', () => {
		expect(matchHint({ name: 'prime', avatarSha256: A }, { name: 'Prime' }, A)).toEqual({
			name: true,
			picture: true,
		})
		expect(matchHint({ name: 'Prime', avatarSha256: null }, { name: 'Other' }, null)).toEqual({
			name: false,
			picture: false,
		})
	})
})

describe('BuzzLinkActionSchema', () => {
	it('refuses an npub and an unknown action', () => {
		expect(
			BuzzLinkActionSchema.safeParse({ action: 'link', pubkey: 'npub1x', base_revision: 1 }).success
		).toBe(false)
		expect(BuzzLinkActionSchema.safeParse({ action: 'nuke', base_revision: 1 }).success).toBe(false)
	})
	it('accepts each action', () => {
		for (const body of [
			{ action: 'link', pubkey: A, base_revision: 1 },
			{ action: 'retire', base_revision: 1 },
			{ action: 'mark_synced', base_revision: 1 },
			{ action: 'use_relay', base_revision: 1, fields: ['name'] },
		]) {
			expect(BuzzLinkActionSchema.safeParse(body).success).toBe(true)
		}
	})
})

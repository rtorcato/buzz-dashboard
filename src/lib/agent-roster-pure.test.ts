import { describe, expect, it } from 'vitest'
import { rosterCounts, rosterEntries } from './agent-roster-pure'

const rec = (id: string, name: string, about = 'About') => ({
	slug: name.toLowerCase(),
	name,
	role: null,
	about,
	avatarSha256: null,
	avatarPath: null,
	agentId: id,
})
const pk = (c: string) => c.repeat(64)

describe('agent roster', () => {
	const relay = [
		{ pubkey: pk('a'), name: 'Bumble', about: 'Old about', picture: null },
		{ pubkey: pk('b'), name: 'Jazz', about: 'About', picture: null },
	]
	const entries = rosterEntries(
		[rec('1', 'Bumble'), rec('2', 'Jazz'), rec('3', 'Ironhide')],
		[
			{ agentId: '1', pubkey: pk('a'), synced: { picture_url: undefined, avatar_sha256: null } },
			{ agentId: '2', pubkey: pk('b'), synced: { picture_url: undefined, avatar_sha256: null } },
		],
		relay
	)

	it('flags a linked record that differs from its relay profile', () => {
		expect(entries[0]?.drift?.map((d) => d.field)).toEqual(['about'])
		expect(entries[1]?.drift).toEqual([])
	})

	it('leaves a record with no live link unlinked and its drift unknown', () => {
		expect(entries[2]).toMatchObject({ pubkey: null, drift: null })
	})

	it('counts the filters', () => {
		expect(rosterCounts(entries)).toEqual({ all: 3, onBuzz: 2, notOnBuzz: 1, outOfSync: 1 })
	})

	it('cannot tell drift when the relay could not be read', () => {
		const out = rosterEntries(
			[rec('1', 'Bumble')],
			[{ agentId: '1', pubkey: pk('a'), synced: null }],
			null
		)
		expect(out[0]?.drift).toBeNull()
	})
})

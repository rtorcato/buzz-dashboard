import { describe, expect, it } from 'vitest'
import {
	AgentFieldsSchema,
	AvatarMetaSchema,
	agentRecordSlug,
	PlatformLinkSchema,
} from './agent-registry'

const HEX = (c: string) => c.repeat(64)

describe('AgentFieldsSchema (#219)', () => {
	it('takes a minimal record', () => {
		expect(AgentFieldsSchema.safeParse({ slug: 'gale', name: 'Gale' }).success).toBe(true)
	})
	it('refuses what the migration refuses', () => {
		const bad = [
			{ slug: 'Gale', name: 'Gale' },
			{ slug: 'gale', name: '' },
			{ slug: 'gale', name: 'n'.repeat(65) },
			{ slug: 'gale', name: 'Gale', role: 'r'.repeat(121) },
			{ slug: 'gale', name: 'Gale', instructions: 'i'.repeat(32001) },
			{ slug: 'gale', name: 'Gale', runtime: 'Goose' },
			{ slug: 'gale', name: 'Gale', avatarSha256: 'abc' },
		]
		for (const b of bad)
			expect(AgentFieldsSchema.safeParse(b).success, JSON.stringify(b)).toBe(false)
	})
})

describe('PlatformLinkSchema', () => {
	it('takes a buzz hex pubkey and any graph id elsewhere', () => {
		expect(PlatformLinkSchema.safeParse({ platform: 'buzz', externalId: HEX('a') }).success).toBe(
			true
		)
		expect(
			PlatformLinkSchema.safeParse({ platform: 'github', externalId: 'gale-bot' }).success
		).toBe(true)
	})
	it('refuses an npub for buzz, spaces and a bad platform', () => {
		expect(PlatformLinkSchema.safeParse({ platform: 'buzz', externalId: 'npub1abc' }).success).toBe(
			false
		)
		expect(PlatformLinkSchema.safeParse({ platform: 'github', externalId: 'a b' }).success).toBe(
			false
		)
		expect(PlatformLinkSchema.safeParse({ platform: 'Git Hub', externalId: 'x' }).success).toBe(
			false
		)
	})
})

describe('AvatarMetaSchema', () => {
	it('takes only 512x512 up to 1 MiB', () => {
		const ok = { sha256: HEX('c'), byteSize: 1_048_576, width: 512, height: 512 }
		expect(AvatarMetaSchema.safeParse(ok).success).toBe(true)
		expect(AvatarMetaSchema.safeParse({ ...ok, width: 256 }).success).toBe(false)
		expect(AvatarMetaSchema.safeParse({ ...ok, byteSize: 1_048_577 }).success).toBe(false)
	})
})

describe('agentRecordSlug', () => {
	it('slugs a display name', () => {
		expect(agentRecordSlug('Alpha Trion')).toBe('alpha-trion')
		expect(agentRecordSlug('  Hive Dashboard! ')).toBe('hive-dashboard')
		expect(agentRecordSlug('Café')).toBe('cafe')
		expect(agentRecordSlug('🐝')).toBe('agent')
		expect(agentRecordSlug('x'.repeat(80))).toHaveLength(63)
	})
})

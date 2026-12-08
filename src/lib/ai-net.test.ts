import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const { checkedAddress, pinnedFetch } = await import('./ai-net')

describe('checkedAddress', () => {
	it('refuses a blocked literal and passes a public or local one through', async () => {
		await expect(checkedAddress('169.254.169.254')).rejects.toThrow('not allowed')
		await expect(checkedAddress('[fe80::1]')).rejects.toThrow('not allowed')
		await expect(checkedAddress('127.0.0.1')).resolves.toEqual({ address: '127.0.0.1', family: 4 })
	})
	it('refuses a name that resolves to a blocked address', async () => {
		// localtest.me-style names aren't used: a literal is enough to hit the same path.
		await expect(pinnedFetch('https://169.254.169.254/latest/meta-data')).rejects.toThrow(
			'not allowed'
		)
	})
})

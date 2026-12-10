import 'server-only'
import { cache } from 'react'
import { historyEnabled, OUTSIDE_WINDOW_DAYS, outsideAgentRows } from './history'
import { buildOutsideAgents, type OutsideAgent } from './outside-agents'

/**
 * Agents outside Buzz with their health (#210). Empty without the history
 * store or on a failed read: a source that isn't connected shows nothing and
 * never takes a page down.
 */
export const loadOutsideAgents = cache(async (): Promise<OutsideAgent[]> => {
	if (!historyEnabled()) return []
	const now = new Date()
	try {
		const since = new Date(now.getTime() - OUTSIDE_WINDOW_DAYS * 86_400_000)
		return buildOutsideAgents(await outsideAgentRows(since, now), Math.floor(now.getTime() / 1000))
	} catch (err) {
		console.error('Outside agents:', err)
		return []
	}
})

import 'server-only'

import { redirect } from 'next/navigation'
import type { Option } from '@/components/agent-form'
import { getOwner } from '@/lib/auth'
import { loadChannelMap } from '@/lib/channel-map'
import { historyEnabled } from '@/lib/history'
import { listProjects } from '@/lib/project-store'
import { registryHive } from '@/lib/registry-route'

/**
 * What New agent and Edit record need: the hive, and the Project and Home
 * channel choices. Not the owner: back to the list. No registry: a 404.
 */
export async function loadFormContext(): Promise<{
	hive: string
	projects: Option[]
	channels: Option[]
}> {
	if (!historyEnabled()) redirect('/agents')
	if (!(await getOwner())) redirect('/agents')
	const h = await registryHive()
	if ('response' in h) redirect('/agents')
	const [projects, map] = await Promise.all([listProjects(h.hive), loadChannelMap()])
	return {
		hive: h.hive,
		projects: projects.map((p) => ({ value: p.id, label: p.name })),
		channels: map.map
			? map.map.rows.filter((c) => !c.archived).map((c) => ({ value: c.id, label: c.name }))
			: [],
	}
}

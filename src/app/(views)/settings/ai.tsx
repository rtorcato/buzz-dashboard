import { connection } from 'next/server'
import { AiSettings } from '@/components/ai-settings'
import { aiStoreAvailable, loadAis, toPublic } from '@/lib/ai-store'
import { getOwner } from '@/lib/auth'

// DESIGN.md → Settings → AI (#246). Owner only; the page gets the list
// without keys, only each key's last four characters.
export async function AiTab() {
	await connection()
	const owner = await getOwner()
	if (!owner) return null
	const available = aiStoreAvailable()
	const ais = await loadAis(owner)
		.then(toPublic)
		.catch(() => [])
	return <AiSettings ais={ais} available={available} />
}

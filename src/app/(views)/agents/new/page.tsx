import type { Metadata } from 'next'
import { AgentForm } from '@/components/agent-form'
import { loadFormContext } from '@/lib/agent-form-data'

export const metadata: Metadata = { title: 'New agent · Hive' }

export default async function NewAgentPage() {
	const { projects, channels } = await loadFormContext()
	return <AgentForm projects={projects} channels={channels} />
}

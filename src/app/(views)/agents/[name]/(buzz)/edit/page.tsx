import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AgentForm } from '@/components/agent-form'
import { loadFormContext } from '@/lib/agent-form-data'
import { AGENT_SLUG_RE } from '@/lib/agent-record-schema'
import { getAgent } from '@/lib/agent-records'
import { loadSync } from '@/lib/agent-sync-data'

export const metadata: Metadata = { title: 'Edit record · Hive' }

type Props = { params: Promise<{ name: string }> }

export default async function EditAgentPage({ params }: Props) {
	const { name } = await params
	const { hive, projects, channels } = await loadFormContext()
	if (!AGENT_SLUG_RE.test(name)) notFound()
	const agent = await getAgent(hive, name)
	if (!agent) notFound()
	const sync = await loadSync(hive, name)
	return <AgentForm agent={agent} projects={projects} channels={channels} sync={sync} />
}

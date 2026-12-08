import { OwnerRequired, ownerPubkeys, requireOwner } from '@/lib/auth'
import { relayHttpBase } from '@/lib/buzz-dm'
import { readServerEnv } from '@/lib/env'
import { loadJobs } from '@/lib/jobs'
import { commandEventProblem } from '@/lib/jobs-command'
import { json } from '@/lib/registry-route'
import { checkRelayWrite, forwardRelayWrite, MAX_BODY, RelayWriteSchema } from '@/lib/relay-write'

// Jobs commands (#108, phase 2): passes one owner-signed run, dry-run, pause
// or resume message to the hive's jobs control channel. The Mac's listener
// acts on it. Same rules as channel admin: the owner's extension signs the
// message and the relay auth, this route checks them and sends them on
// unchanged, and it never signs anything itself.

export async function POST(request: Request) {
	if (!request.headers.get('content-type')?.startsWith('application/json')) {
		return json({ error: 'expected JSON' }, 415)
	}
	let owner: Awaited<ReturnType<typeof requireOwner>>
	try {
		owner = await requireOwner()
	} catch (err) {
		if (err instanceof OwnerRequired) {
			return json({ error: 'owner sign-in required' }, 403)
		}
		throw err
	}
	const channel = process.env['JOBS_CONTROL_CHANNEL']?.trim()
	if (!channel) return json({ error: 'no jobs control channel configured' }, 503)
	let relay: string | null = null
	try {
		relay = relayHttpBase(readServerEnv().buzzRelayUrl)
	} catch {
		relay = null
	}
	if (!relay) return json({ error: 'no relay configured' }, 503)
	const relayUrl = `${relay}/events`

	const { feed } = await loadJobs()
	if (!feed) return json({ error: 'the Mac has not published its jobs' }, 503)

	const text = await request.text()
	if (text.length > 2 * MAX_BODY + 100) return json({ error: 'too large' }, 413)
	let raw: unknown
	try {
		raw = JSON.parse(text)
	} catch {
		return json({ error: 'bad request' }, 400)
	}
	const input = RelayWriteSchema.safeParse(raw)
	if (!input.success) return json({ error: 'bad request' }, 400)

	const labels = feed.jobs.map((j) => j.label)
	const checked = checkRelayWrite(input.data, {
		relayUrl,
		owners: ownerPubkeys(),
		session: owner.via === 'nostr' ? owner.pubkey : null,
		now: Math.floor(Date.now() / 1000),
		problem: (e) => commandEventProblem(e, channel, labels),
	})
	if ('error' in checked) {
		return json({ error: checked.error }, checked.status)
	}
	const answer = await forwardRelayWrite(input.data, relayUrl)
	return answer.ok ? json(answer, 200) : json({ error: answer.error }, 502)
}

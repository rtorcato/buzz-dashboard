import { describe, expect, it } from 'vitest'
import type { Job } from './jobs-parse'
import {
	actionStates,
	canResume,
	effectiveJob,
	KEEP_S,
	lockReason,
	NO_REPLY_S,
	type Pending,
	parseReply,
	RUNNING_S,
	readStored,
	rowCommand,
} from './jobs-ui'

const job = (over: Partial<Job> = {}): Job => ({
	label: 'xyz.buzz.fizz.label-watch',
	name: 'label-watch',
	purpose: '',
	schedule: 'every 2 min',
	next: null,
	loaded: true,
	paused: false,
	pausedBy: null,
	pausedAt: null,
	pausedReason: null,
	missed: false,
	missedAt: null,
	lastRun: null,
	runs: [],
	wakes: [],
	script: null,
	log: null,
	installed: { matches: true, ref: null },
	...over,
})

const sent = (over: Partial<Pending> = {}): Pending => ({
	id: 'a'.repeat(64),
	action: 'run',
	job: 'xyz.buzz.fizz.label-watch',
	sentAt: 1000,
	...over,
})

describe('lockReason', () => {
	it('checks the owner first, then the listener, then the extension', () => {
		expect(lockReason({ owner: false, channelSet: false, signer: 'none' })).toBe('viewer')
		expect(lockReason({ owner: true, channelSet: false, signer: 'none' })).toBe('no-listener')
		expect(lockReason({ owner: true, channelSet: true, signer: 'none' })).toBe('no-signer')
		expect(lockReason({ owner: true, channelSet: true, signer: 'mismatch' })).toBe('no-signer')
		expect(lockReason({ owner: true, channelSet: true, signer: 'checking' })).toBe('checking')
		expect(lockReason({ owner: true, channelSet: true, signer: 'ready' })).toBeNull()
	})
})

describe('parseReply', () => {
	const p = sent()
	it('reads ok and failed replies for this command', () => {
		expect(parseReply('ok run xyz.buzz.fizz.label-watch', p, 5)).toEqual({
			ok: true,
			at: 5,
			output: '',
			cut: false,
		})
		expect(parseReply('failed run xyz.buzz.fizz.label-watch: not loaded', p, 5)).toEqual({
			ok: false,
			at: 5,
			why: 'not loaded',
		})
	})
	it('keeps a dry run output and flags a cut one', () => {
		const dry = sent({ action: 'dry-run' })
		const r = parseReply('ok dry-run xyz.buzz.fizz.label-watch\nwould send 2', dry, 5)
		expect(r).toMatchObject({ ok: true, output: 'would send 2', cut: false })
		const big = parseReply(`ok dry-run xyz.buzz.fizz.label-watch\n${'x'.repeat(4096)}`, dry, 5)
		expect(big).toMatchObject({ ok: true, cut: true })
	})
	it('ignores replies for another action or job', () => {
		expect(parseReply('ok pause xyz.buzz.fizz.label-watch', p, 5)).toBeNull()
		expect(parseReply('ok run xyz.buzz.fizz.other', p, 5)).toBeNull()
		expect(parseReply('hello', p, 5)).toBeNull()
	})
})

describe('rowCommand', () => {
	it('waits, then reads No reply after 2 minutes', () => {
		expect(rowCommand(sent(), 1000 + 10, 0)?.kind).toBe('waiting')
		expect(rowCommand(sent(), 1000 + NO_REPLY_S, 0)?.kind).toBe('no-reply')
	})
	it('a late reply replaces No reply', () => {
		const p = sent({ reply: { ok: true, at: 1000 + 200, output: '', cut: false } })
		expect(rowCommand(p, 1000 + 210, 0)?.kind).toBe('running')
	})
	it('a run stops spinning after 60 seconds and clears with the next feed', () => {
		const p = sent({ reply: { ok: true, at: 2000, output: '', cut: false } })
		expect(rowCommand(p, 2000 + 5, 1500)).toMatchObject({ kind: 'running', spinning: true })
		expect(rowCommand(p, 2000 + RUNNING_S, 1500)).toMatchObject({
			kind: 'running',
			spinning: false,
		})
		expect(rowCommand(p, 2000 + 90, 2001)).toBeNull()
	})
	it('shows a failed reply with its reason', () => {
		const p = sent({ reply: { ok: false, at: 1100, why: 'exit 127' } })
		expect(rowCommand(p, 1200, 0)).toMatchObject({ kind: 'failed', why: 'exit 127' })
	})
	it('a dry run is ready until it is opened', () => {
		const p = sent({ action: 'dry-run', reply: { ok: true, at: 1100, output: 'x', cut: false } })
		expect(rowCommand(p, 1200, 5000)?.kind).toBe('dry-ready')
		expect(rowCommand({ ...p, seen: true }, 1200, 5000)).toBeNull()
	})
	it('forgets a command after a day', () => {
		expect(rowCommand(sent(), 1000 + KEEP_S + 1, 0)).toBeNull()
	})
})

describe('effectiveJob', () => {
	it('shows a confirmed pause before the feed catches up', () => {
		const p = sent({
			action: 'pause',
			reason: 'noisy',
			reply: { ok: true, at: 1100, output: '', cut: false },
		})
		const cmd = rowCommand(p, 1200, 0)
		expect(effectiveJob(job(), cmd)).toMatchObject({
			paused: true,
			pausedBy: 'owner',
			pausedReason: 'noisy',
		})
	})
	it('shows a confirmed resume before the feed catches up', () => {
		const p = sent({ action: 'resume', reply: { ok: true, at: 1100, output: '', cut: false } })
		expect(
			effectiveJob(job({ paused: true, pausedBy: 'owner' }), rowCommand(p, 1200, 0)).paused
		).toBe(false)
	})
})

describe('actions', () => {
	it('turns Run off on a paused job but leaves Dry run', () => {
		const a = actionStates(job({ paused: true, pausedBy: 'owner' }), false)
		expect(a.run).toEqual({ enabled: false, why: 'Resume it first' })
		expect(a['dry-run'].enabled).toBe(true)
		expect(a.resume.enabled).toBe(true)
	})
	it("won't pause the listener's own job", () => {
		const a = actionStates(
			job({ name: 'jobs-listener', label: 'xyz.buzz.fizz.jobs-listener' }),
			false
		)
		expect(a.pause.enabled).toBe(false)
	})
	it('hides Resume for a usage pause, and when unknown while the hive is paused for usage', () => {
		expect(canResume(job({ paused: true, pausedBy: 'usage' }), false)).toBe(false)
		expect(canResume(job({ paused: true }), true)).toBe(false)
		expect(canResume(job({ paused: true }), false)).toBe(true)
		expect(canResume(job({ paused: false }), false)).toBe(false)
	})
})

describe('readStored', () => {
	it('round-trips a command and drops junk and old ones', () => {
		const p = sent({ reply: { ok: false, at: 1100, why: 'no' } })
		const raw = JSON.stringify({
			good: p,
			old: { ...p, sentAt: 1100 - KEEP_S },
			bad: { id: 5 },
			worse: 'x',
		})
		expect(readStored(raw, 1200)).toEqual({ good: p })
		expect(readStored('{not json', 1200)).toEqual({})
		expect(readStored(null, 1200)).toEqual({})
	})
})

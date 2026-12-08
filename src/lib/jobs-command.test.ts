import { describe, expect, it } from 'vitest'
import {
	commandEventProblem,
	commandProblem,
	commandTemplate,
	type JobCommand,
	parseCommand,
} from './jobs-command'

const CH = 'chan-1'
const JOB = 'xyz.buzz.fizz.label-watch'
const cmd = (over: Partial<JobCommand> = {}): JobCommand => ({
	action: 'run',
	job: JOB,
	nonce: 'abcdef12-3456',
	...over,
})
const ev = (c: JobCommand) => commandTemplate(CH, c, 1)

describe('commandTemplate', () => {
	it('round-trips through parseCommand', () => {
		expect(parseCommand(ev(cmd()))).toEqual({ command: cmd(), channelId: CH })
	})
	it('carries a pause reason in the text', () => {
		const e = ev(cmd({ action: 'pause', reason: ' stale pubkey ' }))
		expect(e.content).toBe(`jobs pause ${JOB}: stale pubkey`)
		expect(parseCommand(e)).toMatchObject({ command: { reason: 'stale pubkey' } })
	})
})

describe('commandProblem', () => {
	it('refuses labels outside the hive', () => {
		expect(commandProblem(cmd({ job: 'com.apple.thing' }))).toBe('not a hive job label')
		expect(commandProblem(cmd({ job: `${JOB}; rm -rf /` }))).toBe('not a hive job label')
	})
	it('allows a reason on pause only, without control characters', () => {
		expect(commandProblem(cmd({ reason: 'x' }))).toBe('only a pause takes a reason')
		expect(commandProblem(cmd({ action: 'pause', reason: 'a\nb' }))).toMatch(/line breaks/)
		expect(commandProblem(cmd({ action: 'pause', reason: 'x'.repeat(201) }))).toMatch(/under/)
	})
})

describe('parseCommand', () => {
	it('refuses extra or duplicate tags and other kinds', () => {
		const e = ev(cmd())
		expect(parseCommand({ ...e, kind: 1 })).toEqual({ error: 'not a jobs command' })
		expect(parseCommand({ ...e, tags: [...e.tags, ['x', 'y']] })).toEqual({
			error: 'unexpected x tag',
		})
		expect(parseCommand({ ...e, tags: [...e.tags, ['job', JOB]] })).toEqual({
			error: 'the job tag appears twice',
		})
	})
	it('refuses content that disagrees with the tags', () => {
		const e = ev(cmd())
		expect(parseCommand({ ...e, content: 'jobs pause x' })).toEqual({
			error: 'content must name the command',
		})
	})
})

describe('commandEventProblem', () => {
	it('needs the control channel and a job in the feed', () => {
		expect(commandEventProblem(ev(cmd()), CH, [JOB])).toBeNull()
		expect(commandEventProblem(ev(cmd()), 'other', [JOB])).toBe('not the jobs control channel')
		expect(commandEventProblem(ev(cmd()), CH, [])).toBe('not a job the Mac publishes')
	})
})

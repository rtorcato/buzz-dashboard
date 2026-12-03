import { describe, expect, it } from 'vitest'
import { desktopSteps, stepsText } from './agent-settings'
import { defined } from './test-helpers'

describe('desktopSteps', () => {
	it('names the agent and the new value', () => {
		const steps = desktopSteps('Bumble', 'Model', 'sonnet', false)
		expect(steps.map((s) => s.join(''))).toEqual([
			'Open Buzz Desktop → Agents → Bumble → Edit',
			'Set Model to sonnet',
			'Save. Bumble picks it up on its next turn.',
		])
	})

	it('asks to start a stopped agent', () => {
		expect(defined(desktopSteps('Bumble', 'Effort', 'high', true)[2]).join('')).toBe(
			'Save, then Start Bumble so it loads the new value.'
		)
	})

	it('numbers the steps for the clipboard', () => {
		expect(stepsText([['a'], ['b', 'c']])).toBe('1. a\n2. bc')
	})
})

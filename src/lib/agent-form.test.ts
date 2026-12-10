import { describe, expect, it } from 'vitest'
import {
	changedFields,
	createBody,
	EMPTY_VALUES,
	type FormValues,
	lineCount,
	patchBody,
	slugPreview,
	validate,
} from './agent-form'

const base: FormValues = { ...EMPTY_VALUES, name: 'Bumble', role: 'Coder', about: 'Coder.' }

describe('agent form', () => {
	it('lists changed fields in form order, ignoring surrounding spaces', () => {
		const now = { ...base, about: 'Ships PRs.', role: ' Coder ', avatarSha256: 'a'.repeat(64) }
		expect(changedFields(base, now)).toEqual(['avatarSha256', 'about'])
	})

	it('keeps whitespace in instructions but trims the rest', () => {
		expect(changedFields(base, { ...base, instructions: '  x\n' })).toEqual(['instructions'])
		expect(changedFields({ ...base, instructions: 'x' }, { ...base, instructions: 'x' })).toEqual(
			[]
		)
	})

	it('builds a create body from the filled fields only', () => {
		expect(
			createBody({ ...base, name: ' Ironhide ', role: '', about: '', defaultModel: 'sonnet' }, 'hi')
		).toEqual({
			note: 'hi',
			set: { name: 'Ironhide', default_model: 'sonnet' },
		})
	})

	it('sends only changed fields in an edit, null for an emptied one', () => {
		const now = { ...base, about: '', role: 'Lead' }
		expect(patchBody(base, now, 3)).toEqual({
			base_revision: 3,
			set: { role: 'Lead', about: null },
		})
	})

	it('requires a name and refuses reserved or over-long values', () => {
		expect(validate(EMPTY_VALUES).name).toBeTruthy()
		expect(validate({ ...base, name: 'New' }).name).toMatch(/reserved/)
		expect(validate({ ...base, role: 'x'.repeat(121) }).role).toBeTruthy()
		expect(validate({ ...base, runtime: 'Goose!' }).runtime).toBeTruthy()
		expect(validate({ ...base, runtime: 'goose' })).toEqual({})
	})

	it('previews the slug and counts lines', () => {
		expect(slugPreview('Iron Hide')).toBe('iron-hide')
		expect(slugPreview('  ')).toBe('')
		expect(lineCount('')).toBe(0)
		expect(lineCount('a\nb\nc')).toBe(3)
	})
})

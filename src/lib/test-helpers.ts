/**
 * `value`, or a failed test when it is missing. For specs that index into a
 * result under `noUncheckedIndexedAccess`: a missing item throws, so the
 * assertion after it is never skipped.
 */
export function defined<T>(value: T | undefined, what = 'value'): T {
	if (value === undefined) throw new Error(`Expected ${what} to be defined`)
	return value
}

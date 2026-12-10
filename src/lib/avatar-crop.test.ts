import { describe, expect, it } from 'vitest'
import { type CropView, clampOffset, sourceRect } from './avatar-crop'

const v = (o: Partial<CropView> = {}): CropView => ({
	width: 400,
	height: 200,
	frame: 100,
	zoom: 1,
	x: 0,
	y: 0,
	...o,
})

describe('avatar crop', () => {
	it('centres the shorter side in the frame at zoom 1', () => {
		expect(sourceRect(v())).toEqual({ sx: 100, sy: 0, size: 200 })
	})

	it('zooming in halves the source square', () => {
		const r = sourceRect(v({ zoom: 2 }))
		expect(r.size).toBe(100)
		expect(r.sx).toBe(150)
		expect(r.sy).toBe(50)
	})

	it('clamps a drag so no edge shows', () => {
		expect(clampOffset(v({ x: 999, y: 999 }))).toEqual({ x: 50, y: 0 })
		expect(clampOffset(v({ x: -999, zoom: 2, y: -999 }))).toEqual({ x: -150, y: -50 })
		const r = sourceRect(v({ x: 999 }))
		expect(r.sx).toBe(0)
	})
})

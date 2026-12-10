// The avatar crop dialog's maths (#224). The crop is a square frame over an
// image that can be zoomed and dragged; the output is the frame's pixels at
// OUTPUT px. The server re-crops, resizes and re-encodes whatever it gets, so
// this only has to give it a good square.

export const OUTPUT = 512

export type CropView = {
	/** Natural size of the picture. */
	width: number
	height: number
	/** The square frame's side in screen px. */
	frame: number
	/** 1 = the shorter side just fills the frame. */
	zoom: number
	/** Drag offset in screen px from centred. */
	x: number
	y: number
}

/** The displayed size of the picture at this zoom. */
export function shown(v: Pick<CropView, 'width' | 'height' | 'frame' | 'zoom'>) {
	const cover = v.frame / Math.min(v.width, v.height)
	const scale = cover * v.zoom
	return { w: v.width * scale, h: v.height * scale, scale }
}

/** Keeps the picture covering the frame: no empty edge can show. */
export function clampOffset(v: CropView): { x: number; y: number } {
	const { w, h } = shown(v)
	const mx = Math.max(0, (w - v.frame) / 2)
	const my = Math.max(0, (h - v.frame) / 2)
	return { x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) }
}

/** The source rectangle, in natural pixels, the frame is looking at. */
export function sourceRect(v: CropView): { sx: number; sy: number; size: number } {
	const { w, h, scale } = shown(v)
	const o = clampOffset(v)
	const left = (w - v.frame) / 2 - o.x
	const top = (h - v.frame) / 2 - o.y
	return { sx: left / scale, sy: top / scale, size: v.frame / scale }
}

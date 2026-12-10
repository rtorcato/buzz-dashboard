'use client'

import { ZoomIn, ZoomOut } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog'
import { type CropView, clampOffset, OUTPUT, shown, sourceRect } from '@/lib/avatar-crop'

// DESIGN.md → Agents registry (#217): "Crop the avatar". A square frame over
// the picture; drag or use the arrow keys to move it, the slider to zoom. The
// result is a 512 x 512 PNG that the server still re-crops and re-encodes.

const FRAME = 220
const NUDGE = 8
// Arrow keys move the picture under the frame, so they move it the way they point.
const ARROWS: Record<string, [number, number] | undefined> = {
	ArrowLeft: [-NUDGE, 0],
	ArrowRight: [NUDGE, 0],
	ArrowUp: [0, -NUDGE],
	ArrowDown: [0, NUDGE],
}

export function AvatarCropDialog({
	src,
	onCancel,
	onCropped,
}: {
	/** An object URL or same-origin path; null keeps the dialog closed. */
	src: string | null
	onCancel: () => void
	onCropped: (png: Blob) => void
}) {
	return (
		<Dialog open={src !== null} onOpenChange={(o) => !o && onCancel()}>
			<DialogContent className="max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none sm:max-w-md">
				{src && <Cropper src={src} onCancel={onCancel} onCropped={onCropped} />}
			</DialogContent>
		</Dialog>
	)
}

function Cropper({
	src,
	onCancel,
	onCropped,
}: {
	src: string
	onCancel: () => void
	onCropped: (png: Blob) => void
}) {
	const img = useRef<HTMLImageElement | null>(null)
	const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
	const [natural, setNatural] = useState<{ width: number; height: number } | null>(null)
	const [failed, setFailed] = useState(false)
	const [zoom, setZoom] = useState(1)
	const [pos, setPos] = useState({ x: 0, y: 0 })
	const [busy, setBusy] = useState(false)

	const view = useCallback(
		(z = zoom, p = pos): CropView | null =>
			natural && { ...natural, frame: FRAME, zoom: z, x: p.x, y: p.y },
		[natural, zoom, pos]
	)
	const move = (x: number, y: number) => {
		const v = view(zoom, { x, y })
		if (v) setPos(clampOffset(v))
	}
	const rezoom = (z: number) => {
		setZoom(z)
		const v = view(z)
		if (v) setPos(clampOffset(v))
	}

	const v = view()
	const size = v ? shown(v) : null

	async function apply() {
		const el = img.current
		const cur = view()
		if (!el || !cur) return
		setBusy(true)
		const { sx, sy, size: side } = sourceRect(cur)
		const canvas = document.createElement('canvas')
		canvas.width = canvas.height = OUTPUT
		canvas.getContext('2d')?.drawImage(el, sx, sy, side, side, 0, 0, OUTPUT, OUTPUT)
		canvas.toBlob((blob) => {
			setBusy(false)
			if (blob) onCropped(blob)
			else setFailed(true)
		}, 'image/png')
	}

	return (
		<>
			<DialogHeader>
				<DialogTitle>Crop the avatar</DialogTitle>
				<DialogDescription>Square, saved at 512 × 512.</DialogDescription>
			</DialogHeader>
			<button
				type="button"
				aria-label="Crop frame. Arrow keys move the picture, plus and minus zoom."
				className="relative mx-auto grid touch-none place-items-center overflow-hidden rounded-xl bg-background outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
				style={{ width: FRAME, height: FRAME, cursor: drag.current ? 'grabbing' : 'grab' }}
				onPointerDown={(e) => {
					e.currentTarget.setPointerCapture(e.pointerId)
					drag.current = { x: e.clientX, y: e.clientY, ox: pos.x, oy: pos.y }
				}}
				onPointerMove={(e) => {
					const d = drag.current
					if (d) move(d.ox + e.clientX - d.x, d.oy + e.clientY - d.y)
				}}
				onPointerUp={() => {
					drag.current = null
				}}
				onKeyDown={(e) => {
					const step = ARROWS[e.key]
					if (step) {
						e.preventDefault()
						move(pos.x + step[0], pos.y + step[1])
					} else if (e.key === '+' || e.key === '=') rezoom(Math.min(4, zoom + 0.25))
					else if (e.key === '-') rezoom(Math.max(1, zoom - 0.25))
				}}
			>
				{/* biome-ignore lint/performance/noImgElement: a local crop preview; next/image can't take a blob URL. */}
				<img
					ref={img}
					src={src}
					alt=""
					draggable={false}
					onLoad={(e) =>
						setNatural({
							width: e.currentTarget.naturalWidth,
							height: e.currentTarget.naturalHeight,
						})
					}
					onError={() => setFailed(true)}
					className="max-w-none"
					style={{
						width: size?.w,
						height: size?.h,
						transform: `translate(${pos.x}px, ${pos.y}px)`,
					}}
				/>
				<span
					aria-hidden
					className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-white/90 ring-inset"
				/>
			</button>
			{failed && (
				<p role="alert" className="text-sm text-destructive">
					That picture can&apos;t be read. Try a PNG, JPG or WebP.
				</p>
			)}
			<div className="flex items-center gap-3">
				<ZoomOut className="size-4 text-muted-foreground" aria-hidden />
				<input
					type="range"
					aria-label="Zoom"
					min={1}
					max={4}
					step={0.05}
					value={zoom}
					onChange={(e) => rezoom(Number(e.target.value))}
					className="h-11 flex-1 accent-primary sm:h-6"
				/>
				<ZoomIn className="size-4 text-muted-foreground" aria-hidden />
			</div>
			<DialogFooter>
				<Button variant="ghost" className="h-11 sm:h-9" onClick={onCancel}>
					Cancel
				</Button>
				<Button className="h-11 sm:h-9" disabled={!natural || failed || busy} onClick={apply}>
					Use this crop
				</Button>
			</DialogFooter>
		</>
	)
}

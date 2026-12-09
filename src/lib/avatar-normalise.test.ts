import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const { AVATAR_MAX_INPUT_BYTES, AvatarRejected, normaliseAvatar } = await import(
	'./avatar-normalise'
)

const solid = (width: number, height: number) =>
	sharp({ create: { width, height, channels: 3, background: '#3366cc' } })

async function reason(input: Buffer): Promise<string | undefined> {
	const err = await normaliseAvatar(input).then(
		() => null,
		(e: unknown) => e
	)
	expect(err).toBeInstanceOf(AvatarRejected)
	return (err as InstanceType<typeof AvatarRejected>).reason
}

/** A two-frame animated image in `format`. */
const animated = async (format: 'gif' | 'webp') => {
	const frame = (colour: string) =>
		sharp({ create: { width: 8, height: 8, channels: 3, background: colour } })
			.png()
			.toBuffer()
	const frames = await Promise.all([frame('#ff0000'), frame('#0000ff')])
	return sharp(frames, { join: { animated: true } })
		.toFormat(format)
		.toBuffer()
}

describe('normaliseAvatar (#220)', () => {
	it('rejects oversized input before decoding it', async () => {
		// Not an image at all: if it were decoded, the reason would be not_an_image.
		expect(await reason(Buffer.alloc(AVATAR_MAX_INPUT_BYTES + 1))).toBe('too_large')
	})

	it('rejects bytes that are not an image', async () => {
		expect(await reason(Buffer.from('hello, this is not a picture'))).toBe('not_an_image')
		expect(await reason(Buffer.alloc(0))).toBe('not_an_image')
	})

	it('rejects SVG', async () => {
		const svg = Buffer.from(
			'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
		)
		expect(['unsupported_format', 'not_an_image']).toContain(await reason(svg))
	})

	it('rejects an animated GIF', async () => {
		expect(await reason(await animated('gif'))).toBe('animated')
	})

	it('rejects an animated WebP', async () => {
		expect(await reason(await animated('webp'))).toBe('animated')
	})

	it('rejects an APNG', async () => {
		// A real PNG with an acTL chunk spliced in before IDAT.
		const png = await solid(8, 8).png().toBuffer()
		const idat = png.indexOf('IDAT') - 4
		const actl = Buffer.alloc(20)
		actl.writeUInt32BE(8, 0)
		actl.write('acTL', 4, 'latin1')
		actl.writeUInt32BE(2, 8)
		const apng = Buffer.concat([png.subarray(0, idat), actl, png.subarray(idat)])
		expect(await reason(apng)).toBe('animated')
	})

	it('rejects an image over the pixel limit', async () => {
		const huge = await sharp({
			create: { width: 7000, height: 6000, channels: 3, background: '#000' },
		})
			.png({ compressionLevel: 9 })
			.toBuffer()
		expect(huge.length).toBeLessThan(AVATAR_MAX_INPUT_BYTES)
		expect(await reason(huge)).toBe('too_many_pixels')
	})

	it('drops EXIF and applies its orientation', async () => {
		const jpeg = await solid(64, 32)
			.withExif({ IFD0: { Copyright: 'someone', ImageDescription: 'secret place' } })
			.withMetadata({ orientation: 6 })
			.jpeg()
			.toBuffer()
		const before = await sharp(jpeg).metadata()
		expect(before.exif).toBeDefined()
		expect(before.orientation).toBe(6)

		const out = await normaliseAvatar(jpeg)
		const after = await sharp(out.bytes).metadata()
		expect(after.format).toBe('png')
		expect(after.exif).toBeUndefined()
		expect(after.icc).toBeUndefined()
		expect(after.orientation).toBeUndefined()
		expect(out.bytes.includes(Buffer.from('secret place'))).toBe(false)
	})

	it.each([
		[300, 100],
		[100, 300],
		[64, 64],
		[1, 1],
	])('makes a %ix%i input 512x512', async (w, h) => {
		const out = await normaliseAvatar(await solid(w, h).png().toBuffer())
		const meta = await sharp(out.bytes).metadata()
		expect([meta.width, meta.height]).toEqual([512, 512])
		expect([out.width, out.height]).toEqual([512, 512])
	})

	it('crops to the centre', async () => {
		// Left third red, middle green, right third blue; the crop keeps the middle.
		const strip = await sharp({
			create: { width: 300, height: 100, channels: 3, background: '#00ff00' },
		})
			.composite([
				{
					input: { create: { width: 100, height: 100, channels: 3, background: '#ff0000' } },
					left: 0,
					top: 0,
				},
				{
					input: { create: { width: 100, height: 100, channels: 3, background: '#0000ff' } },
					left: 200,
					top: 0,
				},
			])
			.png()
			.toBuffer()
		const { bytes } = await normaliseAvatar(strip)
		const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
		const px = (x: number, y: number) => {
			const at = (y * info.width + x) * info.channels
			return [data[at], data[at + 1], data[at + 2]]
		}
		expect(px(20, 256)).toEqual([0, 255, 0])
		expect(px(490, 256)).toEqual([0, 255, 0])
	})

	it('hashes the normalised output, so the same picture in two formats matches', async () => {
		const base = solid(200, 200)
		const asPng = await normaliseAvatar(await base.clone().png().toBuffer())
		const again = await normaliseAvatar(await base.clone().png({ compressionLevel: 1 }).toBuffer())
		expect(asPng.sha256).toBe(createHash('sha256').update(asPng.bytes).digest('hex'))
		expect(again.sha256).toBe(asPng.sha256)
	})

	it('accepts a single-frame GIF and a WebP', async () => {
		const gif = await solid(40, 40).gif().toBuffer()
		const webp = await solid(40, 40).webp().toBuffer()
		expect((await normaliseAvatar(gif)).width).toBe(512)
		expect((await normaliseAvatar(webp)).height).toBe(512)
	})
})

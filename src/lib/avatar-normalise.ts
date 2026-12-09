import 'server-only'

import { createHash } from 'node:crypto'
import sharp, { type Metadata } from 'sharp'
import { AVATAR_MAX_BYTES, AVATAR_SIZE_PX } from './history-schema'

// Turns an untrusted upload into the one thing agent_avatars stores (#220): a
// 512x512 PNG with no metadata, hashed after normalising. The relay import
// reuses it, so every avatar goes through the same gate.

/** Input cap, checked before anything decodes. */
export const AVATAR_MAX_INPUT_BYTES = 5 * 1024 * 1024
/** Decoded pixel cap (sharp's limitInputPixels), against decompression bombs. */
export const AVATAR_MAX_INPUT_PIXELS = 40_000_000

export type AvatarRejection =
	| 'too_large'
	| 'not_an_image'
	| 'unsupported_format'
	| 'animated'
	| 'too_many_pixels'
	| 'output_too_large'

/** An upload that can't become an avatar. `reason` is safe to show the owner. */
export class AvatarRejected extends Error {
	constructor(
		readonly reason: AvatarRejection,
		message: string
	) {
		super(message)
		this.name = 'AvatarRejected'
	}
}

export type NormalisedAvatar = {
	bytes: Buffer
	sha256: string
	width: typeof AVATAR_SIZE_PX
	height: typeof AVATAR_SIZE_PX
}

// Still raster formats only. sharp reports AVIF as "heif" with an av1
// compression; other HEIF flavours (HEIC) aren't allowed.
const STILL_FORMATS = new Set(['png', 'jpeg', 'webp', 'gif', 'heif'])

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** True when a PNG has an acTL chunk before its first IDAT: it is an APNG. */
function isApng(png: Buffer): boolean {
	if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) return false
	let at = 8
	while (at + 8 <= png.length) {
		const length = png.readUInt32BE(at)
		const type = png.toString('latin1', at + 4, at + 8)
		if (type === 'acTL') return true
		if (type === 'IDAT' || type === 'IEND') return false
		at += 12 + length
	}
	return false
}

/** Throws AvatarRejected unless `input` is a single-frame raster image. */
async function checkInput(input: Buffer): Promise<void> {
	if (input.length > AVATAR_MAX_INPUT_BYTES) {
		throw new AvatarRejected('too_large', 'image is too large')
	}
	let meta: Metadata
	try {
		meta = await sharp(input, { limitInputPixels: AVATAR_MAX_INPUT_PIXELS }).metadata()
	} catch (err) {
		throw rejection(err)
	}
	// The format comes from the bytes, never from the client's Content-Type.
	const format = meta.format
	if (!format || !STILL_FORMATS.has(format)) {
		throw new AvatarRejected(
			format === undefined ? 'not_an_image' : 'unsupported_format',
			format === undefined ? 'not an image' : `unsupported image format: ${format}`
		)
	}
	if (format === 'heif' && meta.compression !== 'av1') {
		throw new AvatarRejected('unsupported_format', 'unsupported image format: heif')
	}
	if ((meta.pages ?? 1) > 1 || (format === 'png' && isApng(input))) {
		throw new AvatarRejected('animated', 'animated images are not allowed')
	}
}

function rejection(err: unknown): AvatarRejected {
	const text = err instanceof Error ? err.message : ''
	if (/pixel limit/i.test(text)) {
		return new AvatarRejected('too_many_pixels', 'image has too many pixels')
	}
	return new AvatarRejected('not_an_image', 'not an image')
}

/**
 * Validates and normalises an uploaded image: sniffs the real format, refuses
 * SVG and anything animated, applies EXIF orientation, crops to a centred
 * square, resizes to 512x512 and re-encodes as PNG with all metadata dropped
 * (sharp keeps none unless asked). The sha256 is of the output bytes.
 *
 * @throws AvatarRejected for anything that can't become an avatar.
 */
export async function normaliseAvatar(input: Buffer): Promise<NormalisedAvatar> {
	await checkInput(input)
	let bytes: Buffer
	try {
		bytes = await sharp(input, { limitInputPixels: AVATAR_MAX_INPUT_PIXELS, failOn: 'error' })
			.rotate()
			.resize(AVATAR_SIZE_PX, AVATAR_SIZE_PX, { fit: 'cover', position: 'centre' })
			.png()
			.toBuffer()
	} catch (err) {
		throw rejection(err)
	}
	if (bytes.length > AVATAR_MAX_BYTES) {
		throw new AvatarRejected('output_too_large', 'image is too detailed to store')
	}
	return {
		bytes,
		sha256: createHash('sha256').update(bytes).digest('hex'),
		width: AVATAR_SIZE_PX,
		height: AVATAR_SIZE_PX,
	}
}

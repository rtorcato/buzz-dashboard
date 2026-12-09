import {
	AVATAR_MAX_INPUT_BYTES,
	AvatarRejected,
	normaliseAvatar,
} from '../../../../lib/avatar-normalise'
import { storeAvatar } from '../../../../lib/avatar-store'
import { json, signedUpload } from '../../../../lib/registry-route'

// Owner-signed avatar upload (#220). The body is the raw image, signed like the
// other registry writes (NIP-98, payload = sha256 of the bytes), not JSON: that
// keeps the 64KB JSON cap and avoids a base64 round trip. The server decodes,
// squares, resizes and re-encodes it, then answers with the hash of the result.

const STATUS = {
	too_large: 413,
	unsupported_format: 415,
	not_an_image: 422,
	animated: 422,
	too_many_pixels: 422,
	output_too_large: 422,
} as const satisfies Record<AvatarRejected['reason'], number>

export function POST(request: Request) {
	return signedUpload(
		request,
		'/api/agents/avatars',
		AVATAR_MAX_INPUT_BYTES,
		async (hive, bytes) => {
			try {
				const avatar = await normaliseAvatar(bytes)
				return json({ sha256: await storeAvatar(hive, avatar) }, 200)
			} catch (err) {
				if (err instanceof AvatarRejected) {
					return json({ error: err.message, reason: err.reason }, STATUS[err.reason])
				}
				throw err
			}
		}
	)
}

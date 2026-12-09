import { OwnerRequired, requireOwner } from '../../../../../lib/auth'
import { readAvatar } from '../../../../../lib/avatar-store'
import { HEX64_RE } from '../../../../../lib/history-schema'
import { registryHive } from '../../../../../lib/registry-route'

// An agent's stored avatar (#220), by content hash: GET /api/agents/avatars/<sha256>.png.
// Owner-only. The hash names the bytes, so the response never changes.

const FILE_RE = /^([0-9a-f]{64})\.png$/

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
	const { file } = await params
	const sha256 = FILE_RE.exec(file)?.[1]
	if (sha256 === undefined || !HEX64_RE.test(sha256)) return new Response(null, { status: 404 })
	try {
		await requireOwner()
	} catch (err) {
		if (err instanceof OwnerRequired) {
			return Response.json({ error: 'owner sign-in required' }, { status: 403 })
		}
		throw err
	}
	const h = await registryHive()
	if ('response' in h) return h.response
	const bytes = await readAvatar(h.hive, sha256)
	if (!bytes) return new Response(null, { status: 404 })
	return new Response(new Uint8Array(bytes), {
		headers: {
			'content-type': 'image/png',
			'cache-control': 'private, max-age=31536000, immutable',
			'x-content-type-options': 'nosniff',
		},
	})
}

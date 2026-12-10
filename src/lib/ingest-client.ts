// The browser side of the owner's ingest-token calls (#199, #208), shared by
// the Event ingest card and the Connect an agent dialog.

export type CallResult = { ok: true; data: unknown } | { ok: false; error: string }

export async function call(
	url: string,
	method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
	body?: unknown
): Promise<CallResult> {
	try {
		const res = await fetch(url, {
			method,
			headers: body ? { 'content-type': 'application/json' } : undefined,
			body: body ? JSON.stringify(body) : undefined,
		})
		if (res.status === 403) {
			return { ok: false, error: 'Sign in as the owner first.' }
		}
		if (!res.ok) return { ok: false, error: 'That didn’t work. Try again.' }
		return { ok: true, data: res.status === 204 ? null : await res.json() }
	} catch {
		return { ok: false, error: 'That didn’t work. Try again.' }
	}
}

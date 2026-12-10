// Clipboard helpers for the Copy to… dialog (#225). The async Clipboard API
// needs a secure context and a user gesture; where it is missing or refuses,
// text falls back to a hidden textarea and execCommand. Images have no such
// fallback, so the caller points at Download PNG.

/** Copies text. Answers whether it worked. */
export async function copyText(text: string): Promise<boolean> {
	try {
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text)
			return true
		}
	} catch {
		// Fall through to the textarea.
	}
	try {
		const ta = document.createElement('textarea')
		ta.value = text
		ta.setAttribute('readonly', '')
		ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
		document.body.appendChild(ta)
		ta.select()
		const ok = document.execCommand('copy')
		ta.remove()
		return ok
	} catch {
		return false
	}
}

/** Whether this browser can put an image on the clipboard at all. */
export const canCopyImage = (): boolean =>
	typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write

/** Copies a PNG from a same-origin URL. Answers whether it worked. */
export async function copyImage(url: string): Promise<boolean> {
	if (!canCopyImage()) return false
	try {
		// A promise, so Safari keeps the user gesture while the image loads.
		const png = fetch(url, { credentials: 'same-origin' }).then(async (r) => {
			if (!r.ok) throw new Error('avatar')
			return r.blob()
		})
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
		return true
	} catch {
		return false
	}
}

/** Saves text as a file through a temporary link. */
export function downloadText(name: string, text: string, type: string): void {
	const url = URL.createObjectURL(new Blob([text], { type }))
	const a = document.createElement('a')
	a.href = url
	a.download = name
	document.body.appendChild(a)
	a.click()
	a.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { type AskConnection, createAskConnection, type ListenStatus } from '@/lib/ask-connection'
import type { Filter } from '@/lib/ask-relay'
import { AskSignError, assertAllowedKind } from '@/lib/ask-sign'
import type { EventTemplate } from '@/lib/channel-admin'
import { nostrExtension, type SignedEvent } from '@/lib/nostr-browser'

// Owner-signed posting for the Ask an agent panel (#246 step 3). Everything
// happens in the owner's browser: the NIP-07 extension signs, one WebSocket
// (ask-connection.ts) carries the message and the reply, and the dashboard
// server sees neither. The panel only ever asks for kinds 9 and 22242
// (ask-sign.ts), and a send always starts from the owner pressing Enter or a
// button.

export type { ListenStatus }

/**
 * - `checking`: looking for the extension.
 * - `ready`: the extension's key is the signed-in owner's; posting works.
 * - `none`: no extension, no Nostr sign-in, or no relay address.
 * - `mismatch`: the extension holds a different key than the owner's.
 */
export type PosterState = 'checking' | 'ready' | 'none' | 'mismatch'

export type Poster = {
	state: PosterState
	/** Signs `template` with the extension and publishes it; answers the signed event. */
	post: (template: EventTemplate) => Promise<SignedEvent>
	/** Streams matching events, across drops and reconnects; answers the way to stop. */
	listen: (
		filter: Filter,
		onEvent: (e: SignedEvent) => void,
		onStatus?: (s: ListenStatus) => void
	) => Promise<() => void>
}

export function useOwnerPoster(relayUrl: string | null, ownerPubkey: string | null): Poster {
	const [state, setState] = useState<PosterState>('checking')
	const conn = useRef<AskConnection | null>(null)

	useEffect(() => {
		let live = true
		const n = nostrExtension()
		if (!n || !relayUrl || !ownerPubkey) {
			setState('none')
			return
		}
		n.getPublicKey().then(
			(k) => live && setState(k === ownerPubkey ? 'ready' : 'mismatch'),
			() => live && setState('none')
		)
		return () => {
			live = false
		}
	}, [relayUrl, ownerPubkey])

	// The connection lives as long as the panel does.
	useEffect(
		() => () => {
			conn.current?.close()
			conn.current = null
		},
		[]
	)

	const connection = useCallback((): AskConnection => {
		const n = nostrExtension()
		if (!n || !relayUrl) throw new AskSignError('No signer is connected.')
		conn.current ??= createAskConnection(relayUrl, n)
		return conn.current
	}, [relayUrl])

	const post = useCallback(
		async (template: EventTemplate) => {
			assertAllowedKind(template.kind)
			const n = nostrExtension()
			if (!n) throw new AskSignError('No signer is connected.')
			let event: SignedEvent
			try {
				event = await n.signEvent(template)
			} catch {
				throw new AskSignError("The extension didn't sign it. Nothing was sent.")
			}
			if (event.pubkey !== ownerPubkey) {
				throw new AskSignError(
					"The extension signed with a key that isn't yours. Nothing was sent."
				)
			}
			await connection().publish(event)
			return event
		},
		[connection, ownerPubkey]
	)

	const listen = useCallback(
		async (
			filter: Filter,
			onEvent: (e: SignedEvent) => void,
			onStatus?: (s: ListenStatus) => void
		) => connection().listen(filter, onEvent, onStatus),
		[connection]
	)

	return { state, post, listen }
}

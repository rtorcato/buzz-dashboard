import 'server-only'

import { type SQL, sql } from 'drizzle-orm'
import type { NormalisedAvatar } from './avatar-normalise'
import { historyDb } from './history'

// agent_avatars reads and writes (#220). Each takes the database as its last
// argument so tests can hand it a PGlite one; the default is the history store.

/** What these need from a drizzle database: run raw SQL, get rows back. */
export type SqlDb = { execute: (query: SQL) => PromiseLike<{ rows: unknown[] }> }

/** Days an unreferenced avatar survives before the daily sweep may take it. */
export const AVATAR_GC_GRACE_DAYS = 30

/**
 * Files a normalised avatar under (hive, sha256). Content-addressed, so a
 * re-upload of the same image changes nothing. Returns the sha256.
 */
export async function storeAvatar(
	hive: string,
	avatar: NormalisedAvatar,
	db: SqlDb = historyDb()
): Promise<string> {
	await db.execute(sql`
		INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height)
		VALUES (${hive}, ${avatar.sha256}, ${avatar.bytes}, ${avatar.bytes.length}, ${avatar.width}, ${avatar.height})
		ON CONFLICT DO NOTHING
	`)
	return avatar.sha256
}

/** The PNG bytes for (hive, sha256), or null. */
export async function readAvatar(
	hive: string,
	sha256: string,
	db: SqlDb = historyDb()
): Promise<Buffer | null> {
	const res = await db.execute(
		sql`SELECT bytes FROM agent_avatars WHERE hive = ${hive} AND sha256 = ${sha256}`
	)
	const bytes = (res.rows[0] as { bytes?: unknown } | undefined)?.bytes
	return Buffer.isBuffer(bytes) ? bytes : bytes instanceof Uint8Array ? Buffer.from(bytes) : null
}

/**
 * Deletes avatars older than the grace period that no agent points at. A
 * young orphan (an upload whose agent edit hasn't landed yet) is kept. Returns
 * how many rows went.
 */
export async function collectAvatars(db: SqlDb = historyDb()): Promise<number> {
	const res = await db.execute(sql`
		DELETE FROM agent_avatars
		WHERE created_at < now() - make_interval(days => ${AVATAR_GC_GRACE_DAYS})
			AND NOT EXISTS (
				SELECT 1 FROM agents a
				WHERE a.hive = agent_avatars.hive AND a.avatar_sha256 = agent_avatars.sha256
			)
		RETURNING sha256
	`)
	return res.rows.length
}

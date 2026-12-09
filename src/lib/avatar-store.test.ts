import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./history', () => ({ historyDb: () => undefined }))

const { normaliseAvatar } = await import('./avatar-normalise')
const { collectAvatars, readAvatar, storeAvatar } = await import('./avatar-store')

let pg: PGlite
let db: ReturnType<typeof drizzle>

const picture = async (colour: string) =>
	normaliseAvatar(
		await sharp({ create: { width: 90, height: 60, channels: 3, background: colour } })
			.png()
			.toBuffer()
	)

const count = async (): Promise<number> => {
	const r = await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM agent_avatars')
	return r.rows[0]?.n ?? 0
}

beforeAll(async () => {
	pg = new PGlite()
	db = drizzle(pg)
	await migrate(db, { migrationsFolder: `${process.cwd()}/drizzle` })
	await pg.exec(`
		INSERT INTO communities (id, label, relay_url) VALUES
			('acme', 'Acme', 'wss://acme.example/'), ('hobby', 'Hobby', 'wss://hobby.example/');
	`)
}, 60_000)

afterAll(async () => {
	await pg.close()
})

describe('storeAvatar and readAvatar (#220)', () => {
	it('files the same image once, however often it is uploaded', async () => {
		const a = await picture('#ff0000')
		const first = await storeAvatar('acme', a, db)
		const second = await storeAvatar('acme', await picture('#ff0000'), db)
		expect(first).toBe(a.sha256)
		expect(second).toBe(first)
		const r = await pg.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM agent_avatars WHERE hive = 'acme' AND sha256 = '${a.sha256}'`
		)
		expect(r.rows[0]?.n).toBe(1)
	})

	it('reads the bytes back for the right hive only', async () => {
		const a = await picture('#00ff00')
		await storeAvatar('acme', a, db)
		expect((await readAvatar('acme', a.sha256, db))?.equals(a.bytes)).toBe(true)
		expect(await readAvatar('hobby', a.sha256, db)).toBeNull()
		expect(await readAvatar('acme', 'f'.repeat(64), db)).toBeNull()
	})

	it('keeps one copy per hive', async () => {
		const a = await picture('#0000ff')
		await storeAvatar('acme', a, db)
		await storeAvatar('hobby', a, db)
		expect(await readAvatar('hobby', a.sha256, db)).not.toBeNull()
	})
})

describe('collectAvatars (#220)', () => {
	it('deletes old unreferenced rows only', async () => {
		await pg.exec('DELETE FROM agents; DELETE FROM agent_avatars;')
		const old = await picture('#111111')
		const oldKept = await picture('#222222')
		const young = await picture('#333333')
		for (const a of [old, oldKept, young]) await storeAvatar('acme', a, db)
		// The same image in another hive: referencing it in acme must not save it.
		await storeAvatar('hobby', oldKept, db)
		await pg.exec(`
			UPDATE agent_avatars SET created_at = now() - interval '31 days'
			WHERE sha256 IN ('${old.sha256}', '${oldKept.sha256}');
			INSERT INTO agents (hive, slug, name, avatar_sha256) VALUES ('acme', 'gale', 'Gale', '${oldKept.sha256}');
		`)

		expect(await collectAvatars(db)).toBe(2)
		expect(await readAvatar('acme', old.sha256, db)).toBeNull()
		expect(await readAvatar('acme', oldKept.sha256, db)).not.toBeNull()
		expect(await readAvatar('acme', young.sha256, db)).not.toBeNull()
		// hobby's copy of oldKept was old and unreferenced there.
		expect(await readAvatar('hobby', oldKept.sha256, db)).toBeNull()
		expect(await count()).toBe(2)
	})

	it('removes nothing when there is nothing to remove', async () => {
		expect(await collectAvatars(db)).toBe(0)
	})
})

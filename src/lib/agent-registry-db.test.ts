import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// #219: migration 0009_agents and its rollback against a real Postgres
// (PGlite, in process). Every CHECK, unique and foreign key Devastator's
// design names gets a row that must fail.

const DRIZZLE = join(process.cwd(), 'drizzle')
const HEX = (c: string) => c.repeat(64)
const OWNER = HEX('b')
const SHA = HEX('c')
const png = (n: number) => `'\\x${'00'.repeat(n)}'::bytea`

/** A copy of drizzle/ whose journal stops at `lastIdx`. */
function migrationsThrough(lastIdx: number): string {
	const dir = mkdtempSync(join(tmpdir(), 'bd-219-'))
	cpSync(DRIZZLE, dir, { recursive: true })
	const journalPath = join(dir, 'meta', '_journal.json')
	const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
		entries: { idx: number }[]
	}
	journal.entries = journal.entries.filter((e) => e.idx <= lastIdx)
	writeFileSync(journalPath, JSON.stringify(journal))
	return dir
}

let pg: PGlite

const ERRORS: string[] = []
const fails = async (q: string) => {
	const err = await pg.exec(q).then(
		() => null,
		(e: unknown) => e
	)
	expect(err, q).toBeInstanceOf(Error)
	ERRORS.push((err as Error).message)
}
const ok = (q: string) => pg.exec(q)

async function newestHash(): Promise<string> {
	const r = await pg.query<{ hash: string }>(
		'SELECT hash FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1'
	)
	const hash = r.rows[0]?.hash
	if (hash === undefined) throw new Error('no migrations recorded')
	return hash
}

const rollback = (name: string, hash: string) =>
	readFileSync(join(DRIZZLE, 'rollback', name), 'utf8').replace(/'<\d{4} hash>'/, `'${hash}'`)

async function agent(name: string, hive = 'acme', extra = ''): Promise<string> {
	const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
	const r = await pg.query<{ id: string }>(
		`INSERT INTO agents (hive, slug, name${extra ? ', avatar_sha256' : ''})
     VALUES ('${hive}', '${slug}', '${name}'${extra ? `, '${extra}'` : ''}) RETURNING id`
	)
	const id = r.rows[0]?.id
	if (id === undefined) throw new Error('insert returned no id')
	return id
}

beforeAll(async () => {
	pg = new PGlite()
	const db = drizzle(pg)
	// Through 0008, then rows the registry already has, then 0009 on top.
	await migrate(db, { migrationsFolder: migrationsThrough(8) })
	await pg.exec(`
    INSERT INTO communities (id, label, relay_url) VALUES
      ('acme', 'Acme', 'wss://acme.example/'), ('hobby', 'Hobby', 'wss://hobby.example/');
    INSERT INTO projects (id, hive, slug, name)
      VALUES ('00000000-0000-4000-8000-000000000001', 'acme', 'dash', 'Dash');
    INSERT INTO registry_revisions (event_id, hive, project_id, revision, signer_pubkey, change, signed_event)
      VALUES ('${HEX('1')}', 'acme', '00000000-0000-4000-8000-000000000001', 1, '${OWNER}', '{}', '{}');
    INSERT INTO registry_revisions (event_id, hive, channel_id, revision, signer_pubkey, change, signed_event)
      VALUES ('${HEX('2')}', 'acme', 'chan-1', 1, '${OWNER}', '{}', '{}');
  `)
	await migrate(db, { migrationsFolder: DRIZZLE })
}, 60_000) // PGlite boots and runs ten migrations; slow under a full parallel run

afterAll(async () => {
	await pg.close()
})

describe('0009_agents applies on a migrated database (#219)', () => {
	it('keeps the existing revision rows, which pass the new target CHECK', async () => {
		const r = await pg.query<{ n: number }>(
			'SELECT count(*)::int AS n FROM registry_revisions WHERE agent_id IS NULL'
		)
		expect(r.rows[0]?.n).toBe(2)
	})
})

describe('agents', () => {
	it('takes a valid record', async () => {
		await agent('Gale')
	})
	it('refuses a bad slug', async () => {
		await fails(`INSERT INTO agents (hive, slug, name) VALUES ('acme', 'Bad Slug', 'X1')`)
		await fails(`INSERT INTO agents (hive, slug, name) VALUES ('acme', '-lead', 'X2')`)
		await fails(`INSERT INTO agents (hive, slug, name) VALUES ('acme', '${'a'.repeat(64)}', 'X3')`)
	})
	it('refuses an empty or too-long name and over-long text', async () => {
		await fails(`INSERT INTO agents (hive, slug, name) VALUES ('acme', 'e1', '')`)
		await fails(`INSERT INTO agents (hive, slug, name) VALUES ('acme', 'e2', '${'n'.repeat(65)}')`)
		await fails(
			`INSERT INTO agents (hive, slug, name, role) VALUES ('acme', 'e3', 'E3', '${'r'.repeat(121)}')`
		)
		await fails(
			`INSERT INTO agents (hive, slug, name, persona_line) VALUES ('acme', 'e4', 'E4', '${'p'.repeat(201)}')`
		)
		await fails(
			`INSERT INTO agents (hive, slug, name, default_model) VALUES ('acme', 'e5', 'E5', '${'m'.repeat(129)}')`
		)
		await fails(
			`INSERT INTO agents (hive, slug, name, runtime) VALUES ('acme', 'e6', 'E6', 'Goose')`
		)
		await fails(
			`INSERT INTO agents (hive, slug, name, about) VALUES ('acme', 'e7', 'E7', repeat('a', 4001))`
		)
		await fails(
			`INSERT INTO agents (hive, slug, name, instructions) VALUES ('acme', 'e8', 'E8', repeat('i', 32001))`
		)
		await ok(
			`INSERT INTO agents (hive, slug, name, instructions) VALUES ('acme', 'e9', 'E9', repeat('i', 32000))`
		)
	})
	it('refuses a missing or unknown hive', async () => {
		await fails(`INSERT INTO agents (slug, name) VALUES ('nohive', 'No Hive')`)
		await fails(`INSERT INTO agents (hive, slug, name) VALUES ('nowhere', 'nowhere', 'Nowhere')`)
	})
	it('refuses a duplicate slug in one community, not across two', async () => {
		await agent('Slugged')
		await fails(`INSERT INTO agents (hive, slug, name) VALUES ('acme', 'slugged', 'Other')`)
		await agent('Slugged', 'hobby')
	})
	it('refuses two live agents with one name, any case; an archived one frees it', async () => {
		await agent('Breeze')
		await fails(`INSERT INTO agents (hive, slug, name) VALUES ('acme', 'breeze-2', 'BREEZE')`)
		await ok(`UPDATE agents SET archived_at = now() WHERE hive = 'acme' AND slug = 'breeze'`)
		await ok(`INSERT INTO agents (hive, slug, name) VALUES ('acme', 'breeze-2', 'BREEZE')`)
	})
	it('nulls project_id when the project goes', async () => {
		await ok(`
      INSERT INTO projects (id, hive, slug, name) VALUES ('00000000-0000-4000-8000-000000000002', 'acme', 'gone', 'Gone');
      INSERT INTO agents (hive, slug, name, project_id) VALUES ('acme', 'proj', 'Proj', '00000000-0000-4000-8000-000000000002');
      DELETE FROM projects WHERE id = '00000000-0000-4000-8000-000000000002';
    `)
		const r = await pg.query<{ project_id: string | null }>(
			`SELECT project_id FROM agents WHERE slug = 'proj'`
		)
		expect(r.rows[0]?.project_id).toBeNull()
	})
})

describe('agent_avatars', () => {
	it('takes a 512x512 avatar and the same image again in another community', async () => {
		await ok(`
      INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height) VALUES ('acme', '${SHA}', ${png(4)}, 4, 512, 512);
      INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height) VALUES ('hobby', '${SHA}', ${png(4)}, 4, 512, 512);
    `)
		const r = await pg.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM agent_avatars WHERE sha256 = '${SHA}'`
		)
		expect(r.rows[0]?.n).toBe(2)
	})
	it('refuses a non-512 avatar, a wrong byte_size, a bad hash and over 1 MiB', async () => {
		await fails(
			`INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height) VALUES ('acme', '${HEX('d')}', ${png(4)}, 4, 256, 512)`
		)
		await fails(
			`INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height) VALUES ('acme', '${HEX('d')}', ${png(4)}, 4, 512, 511)`
		)
		await fails(
			`INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height) VALUES ('acme', '${HEX('d')}', ${png(4)}, 5, 512, 512)`
		)
		await fails(
			`INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height) VALUES ('acme', '${HEX('D')}', ${png(4)}, 4, 512, 512)`
		)
		await fails(
			`INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height) VALUES ('acme', '${HEX('e')}', decode(repeat('00', 1048577), 'hex'), 1048577, 512, 512)`
		)
	})
	it('lets an agent use only its own community’s avatar, and keeps it while used', async () => {
		await agent('Painted', 'acme', SHA)
		await fails(
			`INSERT INTO agents (hive, slug, name, avatar_sha256) VALUES ('acme', 'unknown-pic', 'Unknown Pic', '${HEX('f')}')`
		)
		await ok(`
      INSERT INTO agent_avatars (hive, sha256, bytes, byte_size, width, height) VALUES ('hobby', '${HEX('9')}', ${png(2)}, 2, 512, 512);
    `)
		await fails(
			`INSERT INTO agents (hive, slug, name, avatar_sha256) VALUES ('acme', 'other-pic', 'Other Pic', '${HEX('9')}')`
		)
		await fails(`DELETE FROM agent_avatars WHERE hive = 'acme' AND sha256 = '${SHA}'`)
	})
})

describe('agent_platform_links', () => {
	let id: string
	beforeAll(async () => {
		id = await agent('Linked')
	})
	const link = (platform: string, external: string, hive = 'acme', agentId = id) =>
		`INSERT INTO agent_platform_links (hive, agent_id, platform, external_id, linked_by)
     VALUES ('${hive}', '${agentId}', '${platform}', '${external}', '${OWNER}')`

	it('takes a buzz hex pubkey and refuses an npub', async () => {
		await ok(link('buzz', HEX('a')))
		await fails(link('buzz', `npub1${'q'.repeat(58)}`))
	})
	it('allows one live link per platform; a retired one frees the slot', async () => {
		await fails(link('buzz', HEX('7')))
		await ok(`UPDATE agent_platform_links SET retired_at = now() WHERE external_id = '${HEX('a')}'`)
		await ok(link('buzz', HEX('7')))
	})
	it('maps one identity to one record per community', async () => {
		const other = await agent('Other Linked')
		await fails(link('buzz', HEX('7'), 'acme', other))
		const there = await agent('Linked', 'hobby')
		await ok(link('buzz', HEX('7'), 'hobby', there))
	})
	it('refuses a link whose community differs from its agent’s', async () => {
		await fails(link('claude-code', 'session-1', 'hobby', id))
	})
	it('refuses a bad platform, a bad external id and a bad linked_by', async () => {
		await fails(link('Claude Code', 'x'))
		await fails(link('github', 'has space'))
		await fails(link('github', 'x'.repeat(129)))
		await fails(
			`INSERT INTO agent_platform_links (hive, agent_id, platform, external_id, linked_by) VALUES ('acme', '${id}', 'github', 'gale', 'npub1x')`
		)
	})
	it('refuses a missing hive', async () => {
		await fails(
			`INSERT INTO agent_platform_links (agent_id, platform, external_id, linked_by) VALUES ('${id}', 'github', 'nohive', '${OWNER}')`
		)
	})
})

describe('registry_revisions for agents', () => {
	it('takes an agent revision with no project or channel, once per revision', async () => {
		const id = await agent('Revised')
		const rev = (eventId: string) =>
			`INSERT INTO registry_revisions (event_id, hive, agent_id, revision, signer_pubkey, change, signed_event)
       VALUES ('${eventId}', 'acme', '${id}', 1, '${OWNER}', '{}', '{}')`
		await ok(rev(HEX('3')))
		// Same agent, same revision, another event: the unique refuses it.
		await fails(rev(HEX('4')))
		await ok(rev(HEX('5')).replace(`'${id}', 1,`, `'${id}', 2,`))
	})
	it('refuses an agent revision that also names a project, and one with no target', async () => {
		const id = await agent('Targeted')
		await fails(
			`INSERT INTO registry_revisions (event_id, hive, agent_id, project_id, revision, signer_pubkey, change, signed_event)
       VALUES ('${HEX('6')}', 'acme', '${id}', '00000000-0000-4000-8000-000000000001', 1, '${OWNER}', '{}', '{}')`
		)
		await fails(
			`INSERT INTO registry_revisions (event_id, hive, revision, signer_pubkey, change, signed_event)
       VALUES ('${HEX('8')}', 'acme', 1, '${OWNER}', '{}', '{}')`
		)
	})
})

describe('rollback', () => {
	it('0009_agents_down runs clean, then 0008_communities_down after it', async () => {
		await pg.exec(rollback('0009_agents_down.sql', await newestHash()))
		const tables = await pg.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name IN ('agents','agent_avatars','agent_platform_links')`
		)
		expect(tables.rows[0]?.n).toBe(0)
		const cols = await pg.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'registry_revisions' AND column_name = 'agent_id'`
		)
		expect(cols.rows[0]?.n).toBe(0)
		const revs = await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM registry_revisions')
		expect(revs.rows[0]?.n).toBe(2)
		// The old target CHECK is back.
		await fails(
			`INSERT INTO registry_revisions (event_id, hive, revision, signer_pubkey, change, signed_event)
       VALUES ('${HEX('9')}', 'acme', 1, '${OWNER}', '{}', '{}')`
		)
		await pg.exec(rollback('0008_communities_down.sql', await newestHash()))
		const left = await pg.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name = 'communities'`
		)
		expect(left.rows[0]?.n).toBe(0)
	})
})

// Every refusal above, in order, must come from the rule it targets, not from
// a typo or another constraint that happens to fail first.
describe('each refusal hits its own constraint', () => {
	it('matches the expected constraint, in order', () => {
		const expected = [
			'"agents_slug_ck"',
			'"agents_slug_ck"',
			'"agents_slug_ck"',
			'"agents_name_ck"',
			'"agents_name_ck"',
			'"agents_role_ck"',
			'"agents_persona_line_ck"',
			'"agents_default_model_ck"',
			'"agents_runtime_ck"',
			'"agents_about_ck"',
			'"agents_instructions_ck"',
			'column "hive" of relation "agents"',
			'"agents_hive_communities_id_fk"',
			'"agents_hive_slug_uq"',
			'"agents_hive_live_name_uq"',
			'"agent_avatars_dims_ck"',
			'"agent_avatars_dims_ck"',
			'"agent_avatars_size_ck"',
			'"agent_avatars_sha256_ck"',
			'"agent_avatars_size_ck"',
			'"agents_avatar_fk"',
			'"agents_avatar_fk"',
			'"agents_avatar_fk"',
			'"agent_platform_links_buzz_ck"',
			'"agent_platform_links_live_uq"',
			'"agent_platform_links_pk"',
			'"agent_platform_links_agent_fk"',
			'"agent_platform_links_platform_ck"',
			'"agent_platform_links_external_id_ck"',
			'"agent_platform_links_external_id_ck"',
			'"agent_platform_links_linked_by_ck"',
			'column "hive" of relation "agent_platform_links"',
			'"registry_revisions_agent_rev_uq"',
			'"registry_revisions_target_ck"',
			'"registry_revisions_target_ck"',
			'"registry_revisions_target_ck"',
		]
		expect(ERRORS).toHaveLength(expected.length)
		ERRORS.forEach((message, i) => {
			expect(message).toContain(expected[i])
		})
	})
})

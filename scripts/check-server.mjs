// Starts the dev server and the built standalone server (what Docker ships) and
// asks each for /api/health. Route errors such as two names for one dynamic
// segment only show when a server runs, so `next build` alone misses them (#274).
// Run `pnpm build` first.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const TIMEOUT_MS = 120_000
const HOST = '127.0.0.1'

async function freePort() {
	const server = createServer().listen(0, HOST)
	await once(server, 'listening')
	const { port } = server.address()
	server.close()
	return port
}

async function check(label, args) {
	const port = await freePort()
	// No saved settings and no database: the check never leaves this machine.
	const config = mkdtempSync(join(tmpdir(), 'check-server-'))
	const child = spawn(process.execPath, args(port), {
		env: {
			...process.env,
			PORT: String(port),
			HOSTNAME: HOST,
			BUZZ_CONFIG_DIR: config,
			BUZZ_RELAY_URL: '',
			DATABASE_URL: '',
			NEXT_TELEMETRY_DISABLED: '1',
		},
		// Its own process group, so the workers it forks are stopped with it.
		detached: true,
		stdio: ['ignore', 'pipe', 'pipe'],
	})
	let output = ''
	for (const stream of [child.stdout, child.stderr]) {
		stream.on('data', (chunk) => {
			output += chunk
		})
	}
	const closed = once(child, 'close')
	try {
		const deadline = Date.now() + TIMEOUT_MS
		while (child.exitCode === null && Date.now() < deadline) {
			const ok = await fetch(`http://${HOST}:${port}/api/health`, {
				signal: AbortSignal.timeout(30_000),
			}).then(
				(res) => res.ok,
				() => false
			)
			if (ok) {
				console.log(`${label}: OK`)
				return true
			}
			await sleep(500)
		}
		console.error(`${label}: /api/health never answered\n${output}`)
		return false
	} finally {
		if (child.exitCode === null) process.kill(-child.pid, 'SIGTERM')
		await closed
		rmSync(config, { recursive: true, force: true })
	}
}

const dev = await check('dev server', (port) => [
	'node_modules/next/dist/bin/next',
	'dev',
	'-H',
	HOST,
	'-p',
	String(port),
])
const built = await check('built server', () => ['.next/standalone/server.js'])
process.exit(dev && built ? 0 : 1)

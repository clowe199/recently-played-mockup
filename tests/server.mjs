import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

/** Runs the built server the way a host would, on a port of its own. */
export async function startServer(env) {
  const port = await freePort()
  const clean = { ...process.env }
  for (const name of ['CRON_SECRET', 'DATABASE_URL', 'POSTGRES_URL', 'DATA_DIR', 'SITE_NAME', 'HOME_URL']) delete clean[name]
  const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', String(port)], {
    cwd: root,
    env: { ...clean, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (d) => (output += d))
  child.stderr.on('data', (d) => (output += d))
  const base = `http://127.0.0.1:${port}`

  const deadline = Date.now() + 20_000
  for (;;) {
    if (child.exitCode !== null || Date.now() > deadline) {
      child.kill()
      throw new Error(`The server did not start. Run "npm run build" first.\n${output}`)
    }
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break
    await new Promise((r) => setTimeout(r, 100))
  }

  let key = env.CRON_SECRET ?? null
  return {
    base,
    get key() { return key },
    set key(value) { key = value },
    /** The key a fresh server puts in its Connect link, or null. */
    async keyOnSetup() {
      const html = await (await fetch(`${base}/setup`)).text()
      return html.match(/stylo:\/\/connect\?[^"]*?key=([0-9a-f]+)/)?.[1] ?? null
    },
    async send(method, route, body, auth = key) {
      const res = await fetch(base + route, {
        method,
        headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      })
      return { status: res.status, body: await res.json() }
    },
    async get(route) {
      const res = await fetch(base + route)
      return { status: res.status, body: await res.json() }
    },
    stop() {
      return new Promise((resolve) => {
        if (child.exitCode !== null) return resolve()
        child.once('exit', resolve)
        child.kill()
      })
    },
  }
}

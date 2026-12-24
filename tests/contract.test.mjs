// What stylo relies on, asked over HTTP of a real running server, once for
// each place plays can be kept. See docs/stylo-api.md.

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { startServer } from './server.mjs'

const T = 1_760_000_000_000
const HOUR = 3_600_000
const play = (name, playedAt, more = {}) => ({ name, artist: 'Test Artist', durationMs: 180_000, playedAt, ...more })

const storage = {
  async folder() {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'recently-played-'))
    return { env: { DATA_DIR: dir }, close: () => rm(dir, { recursive: true, force: true }) }
  },
  async postgres(before = '') {
    const db = await PGlite.create()
    if (before) await db.exec(before)
    const socket = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1', maxConnections: 10 })
    await socket.start()
    const at = socket.getServerConn()
    return {
      env: { DATABASE_URL: `postgres://postgres:postgres@${at}/postgres?sslmode=disable` },
      close: async () => {
        await socket.stop()
        await db.close()
      },
    }
  },
}

for (const [kind, open] of Object.entries(storage)) {
  describe(`plays kept in ${kind}`, () => {
    let store
    let server
    before(async () => {
      store = await open()
      server = await startServer(store.env)
    })
    after(async () => {
      await server?.stop()
      await store?.close()
    })

    const times = async (title) =>
      (await server.get(`/api/apple-music/track-history?title=${encodeURIComponent(title)}&artist=Test%20Artist`)).body.plays
        .map((p) => p.playedAt)

    test('refuses writes until it has a key', async () => {
      const res = await server.send('POST', '/api/scrobble', play('Early', T), 'anything')
      assert.equal(res.status, 401)
      assert.match(res.body.error, /no key yet/)
    })

    test('hands out its key on /setup until stylo connects, then never again', async () => {
      server.key = await server.keyOnSetup()
      assert.ok(server.key)
      assert.equal(await server.keyOnSetup(), server.key, 'opening setup twice gives the same key')

      // stylo's connection test: an empty play with the key.
      assert.equal((await server.send('POST', '/api/scrobble', {})).status, 400)
      assert.equal(await server.keyOnSetup(), null)
      assert.equal((await server.get('/api/apple-music/history?limit=0')).body.totalTracks, 0)
    })

    test('every write needs the key', async () => {
      for (const [method, route] of [
        ['POST', '/api/scrobble'], ['DELETE', '/api/scrobble'], ['POST', '/api/scrobble/batch'],
        ['PATCH', '/api/scrobble/time'], ['PATCH', '/api/scrobble/artwork'], ['POST', '/api/now-playing'],
      ]) {
        assert.equal((await server.send(method, route, {}, null)).status, 401, `${method} ${route} with no key`)
        assert.equal((await server.send(method, route, {}, 'wrong')).status, 401, `${method} ${route} with a wrong key`)
        assert.equal((await server.send(method, route, 'not json')).status, 400, `${method} ${route} with a bad body`)
        assert.equal((await server.send(method, route, 'null')).status, 400, `${method} ${route} with null`)
      }
    })

    test('stores a play once, however often it is sent', async () => {
      assert.deepEqual((await server.send('POST', '/api/scrobble', play('Once', T))).body, { success: true, inserted: true })
      assert.equal((await server.send('POST', '/api/scrobble', play('once', T + 20_000))).body.inserted, false)
      assert.equal((await server.send('POST', '/api/scrobble', play('Once', T + HOUR))).body.inserted, true)
      assert.deepEqual(await times('Once'), [T + HOUR, T])
    })

    test('stores a play once when copies arrive together', async () => {
      const sent = await Promise.all(
        Array.from({ length: 8 }, () => server.send('POST', '/api/scrobble', play('Together', T))))
      assert.equal(sent.filter((r) => r.body.inserted).length, 1)
      assert.deepEqual(await times('Together'), [T])
    })

    test('refuses a time in seconds', async () => {
      assert.equal((await server.send('POST', '/api/scrobble', play('Seconds', T / 1000))).status, 400)
    })

    test('takes many plays at once, and says how many were new', async () => {
      const plays = Array.from({ length: 200 }, (_, i) => play(`Import ${i}`, T - (i + 1) * HOUR))
      assert.deepEqual((await server.send('POST', '/api/scrobble/batch', { plays })).body, { success: true, inserted: 200 })
      const again = [...plays.slice(0, 3), play('Import new', T - 900 * HOUR), play('Import new', T - 900 * HOUR)]
      assert.equal((await server.send('POST', '/api/scrobble/batch', { plays: again })).body.inserted, 1)
    })

    test('a batch with one bad play stores none of them', async () => {
      const res = await server.send('POST', '/api/scrobble/batch', { plays: [play('Good', T), { name: 'Bad' }] })
      assert.equal(res.status, 400)
      assert.deepEqual(await times('Good'), [])
      assert.equal((await server.send('POST', '/api/scrobble/batch', { plays: 'x' })).status, 400)
      assert.equal((await server.send('POST', '/api/scrobble/batch', { plays: Array(1001).fill(play('Many', T)) })).status, 413)
    })

    test('moves an estimated play to its real time', async () => {
      await server.send('POST', '/api/scrobble', play('Moved', T, { timeEstimated: true }))
      const fix = { name: 'Moved', artist: 'Test Artist', from: T, to: T - HOUR, durationMs: 200_000 }
      assert.deepEqual((await server.send('PATCH', '/api/scrobble/time', fix)).body, { success: true, updated: 1, removed: 0 })
      assert.deepEqual(await times('Moved'), [T - HOUR])
      assert.deepEqual((await server.send('PATCH', '/api/scrobble/time', fix)).body, { success: true, updated: 0, removed: 0 })
    })

    test('an estimate whose real play is already here is dropped, not doubled', async () => {
      await server.send('POST', '/api/scrobble', play('Doubled', T))
      await server.send('POST', '/api/scrobble', play('Doubled', T + HOUR, { timeEstimated: true }))
      const fix = { name: 'Doubled', artist: 'Test Artist', from: T + HOUR, to: T + 5_000 }
      assert.deepEqual((await server.send('PATCH', '/api/scrobble/time', fix)).body, { success: true, updated: 0, removed: 1 })
      assert.deepEqual(await times('Doubled'), [T])
    })

    test('takes back estimates only', async () => {
      await server.send('POST', '/api/scrobble', play('Guess', T, { timeEstimated: true }))
      await server.send('POST', '/api/scrobble', play('Real', T))
      await server.send('POST', '/api/scrobble', play('Confirmed', T, { timeEstimated: true }))
      await server.send('POST', '/api/scrobble', play('Confirmed', T + 1_000))
      const undo = async (name) =>
        (await server.send('DELETE', '/api/scrobble', { name, artist: 'Test Artist', playedAt: T })).body.removed
      assert.equal(await undo('Guess'), 1)
      assert.equal(await undo('Real'), 0)
      assert.equal(await undo('Confirmed'), 0)
      assert.deepEqual([await times('Guess'), await times('Real'), await times('Confirmed')], [[], [T], [T]])
    })

    test('adds artwork that arrives late', async () => {
      const at = T + 50 * HOUR
      await server.send('POST', '/api/scrobble', play('Cover', at))
      const artworkURL = 'https://example.com/cover.jpg'
      assert.equal((await server.send('PATCH', '/api/scrobble/artwork', { playedAt: at, artworkURL })).body.updated, true)
      assert.equal((await server.get('/api/apple-music/history?limit=1')).body.history[0].artwork, artworkURL)
    })

    test('shows what is playing until it is cleared', async () => {
      await server.send('POST', '/api/now-playing', { name: 'Live', artist: 'Test Artist' })
      assert.equal((await server.get('/api/now-playing')).body.track.name, 'Live')
      await server.send('POST', '/api/now-playing', { clear: true })
      assert.equal((await server.get('/api/now-playing')).body.track, null)
    })

    test('counts one artist the same everywhere', async () => {
      const artist = (await server.get('/api/apple-music/artist-history?artist=test%20artist')).body
      const all = (await server.get('/api/apple-music/history?limit=0')).body
      assert.equal(artist.totalPlays, all.totalTracks)
      assert.equal(all.uniqueArtists, 1)
      assert.deepEqual(all.history, [])
    })

    test('everything is still there after a restart', async () => {
      const total = async () => (await server.get('/api/apple-music/history?limit=0')).body
      const before = await total()
      const key = server.key
      await server.stop()
      server = await startServer(store.env)
      server.key = key
      assert.deepEqual(await total(), before)
      assert.deepEqual(await times('Moved'), [T - HOUR])
      assert.deepEqual(await times('Guess'), [])
      assert.deepEqual(await times('Confirmed'), [T])
      assert.equal(await server.keyOnSetup(), null, 'still connected')
      assert.equal((await server.send('POST', '/api/scrobble', play('After', T))).body.inserted, true)
    })
  })
}

describe('a key of your own (CRON_SECRET)', () => {
  let store
  let server
  before(async () => {
    store = await storage.folder()
    server = await startServer({ ...store.env, CRON_SECRET: 'my-own-key' })
  })
  after(async () => {
    await server?.stop()
    await store?.close()
  })

  test('works, and never appears on /setup', async () => {
    const html = await (await fetch(`${server.base}/setup`)).text()
    assert.match(html, /stylo:\/\/connect\?url=/)
    assert.doesNotMatch(html, /my-own-key/)
    assert.equal((await server.send('POST', '/api/scrobble', play('Mine', T))).body.inserted, true)
  })
})

describe('a database from before times could be estimated', () => {
  let store
  let server
  before(async () => {
    store = await storage.postgres(`
      CREATE TABLE scrobbles (
        id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, artist TEXT NOT NULL, album TEXT,
        artwork TEXT, played_at BIGINT NOT NULL, duration_ms BIGINT NOT NULL
      );
      CREATE TABLE stylo_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO scrobbles (name, artist, played_at, duration_ms) VALUES ('Old', 'Test Artist', ${T}, 1000);
      INSERT INTO stylo_meta VALUES ('key', 'abc123'), ('claimed_at', '1');
    `)
    server = await startServer(store.env)
    server.key = 'abc123'
  })
  after(async () => {
    await server?.stop()
    await store?.close()
  })

  test('keeps its plays and key, and takes new ones', async () => {
    assert.equal((await server.send('POST', '/api/scrobble', play('Old', T))).body.inserted, false)
    assert.equal((await server.send('POST', '/api/scrobble', play('New', T))).body.inserted, true)
    const undo = await server.send('DELETE', '/api/scrobble', { name: 'Old', artist: 'Test Artist', playedAt: T })
    assert.equal(undo.body.removed, 0)
    assert.equal((await server.get('/api/apple-music/history?limit=0')).body.totalTracks, 2)
  })
})

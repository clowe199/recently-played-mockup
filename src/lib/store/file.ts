import { promises as fs } from 'node:fs'
import path from 'node:path'
import { MemoryStore } from './memory'
import type { Scrobble, TimeCorrection } from './types'

/**
 * The memory store, plus a folder that outlives the process.
 *
 * `plays.jsonl` is an append-only log, one JSON object per line: either a
 * play, or a note about an earlier one: `{"art":[playedAt,url]}` for artwork
 * that arrived late, `{"time":{…}}` for a corrected time, `{"undo":{…}}` for an
 * estimate taken back. Reading the file replays them in order. Appending
 * means a crash mid-write can cost at most the line being written, and the
 * file can be read, grepped or backed up with nothing but a text editor.
 * `meta.json` holds the handful of settings and is rewritten whole.
 *
 * One process owns the folder. That is true of `next start`, Docker and a
 * Railway service, which are the places this store is used.
 */
export class FileStore extends MemoryStore {
  readonly kind = 'file' as const
  readonly persistent: boolean

  private readonly playsPath: string
  private readonly metaPath: string
  /** Writes go through one chain so two requests cannot interleave lines. */
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(private readonly dir: string, persistent: boolean) {
    super()
    this.persistent = persistent
    this.playsPath = path.join(dir, 'plays.jsonl')
    this.metaPath = path.join(dir, 'meta.json')
  }

  /** Throws if the folder cannot be created or written to. */
  static async open(dir: string, persistent: boolean): Promise<FileStore> {
    const store = new FileStore(dir, persistent)
    await fs.mkdir(dir, { recursive: true })
    await fs.appendFile(store.playsPath, '')
    await store.load()
    return store
  }

  private async load(): Promise<void> {
    const text = await fs.readFile(this.playsPath, 'utf8')
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      let row: unknown
      try {
        row = JSON.parse(line)
      } catch {
        continue // a torn final line from a crash; everything before it is fine
      }
      if (!row || typeof row !== 'object') continue
      const art = (row as { art?: unknown }).art
      if (Array.isArray(art)) {
        const match = this.findByPlayedAt(Number(art[0]))
        if (match && typeof art[1] === 'string') match.artwork = art[1]
        continue
      }
      const { time, undo } = row as { time?: TimeCorrection; undo?: { name: string; artist: string; playedAt: number } }
      if (time) {
        await super.correctTime(time)
        continue
      }
      if (undo) {
        await super.removeEstimated(undo.name, undo.artist, undo.playedAt)
        continue
      }
      const s = row as Scrobble
      if (typeof s.name === 'string' && typeof s.artist === 'string' && typeof s.playedAt === 'number') {
        // Through the same check as when it arrived, so a real play that
        // confirmed an estimate confirms it again.
        await super.addScrobbles([s])
      }
    }

    try {
      const meta = JSON.parse(await fs.readFile(this.metaPath, 'utf8'))
      for (const [k, v] of Object.entries(meta)) if (typeof v === 'string') this.meta.set(k, v)
    } catch {
      // no meta yet
    }
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.catch(() => {})
    return next
  }

  private note(line: object): Promise<void> {
    return fs.appendFile(this.playsPath, JSON.stringify(line) + '\n')
  }

  async addScrobbles(plays: Scrobble[]): Promise<number> {
    return this.enqueue(async () => {
      const worthKeeping = plays.filter((s) => {
        const same = this.sameListen(s)
        return !same || (same.estimated && !s.estimated)
      })
      if (worthKeeping.length === 0) return 0
      // Disk first: a play that is on screen but not on disk would vanish on
      // the next restart, which is the exact failure this store exists to end.
      await fs.appendFile(this.playsPath, worthKeeping.map((s) => JSON.stringify(s) + '\n').join(''))
      return super.addScrobbles(worthKeeping)
    })
  }

  async correctTime(c: TimeCorrection): Promise<'updated' | 'removed' | 'none'> {
    return this.enqueue(async () => {
      if (!this.findExact(c.name, c.artist, c.from)) return 'none'
      await this.note({ time: c })
      return super.correctTime(c)
    })
  }

  async removeEstimated(name: string, artist: string, playedAt: number): Promise<boolean> {
    return this.enqueue(async () => {
      if (!this.findExact(name, artist, playedAt)?.estimated) return false
      await this.note({ undo: { name, artist, playedAt } })
      return super.removeEstimated(name, artist, playedAt)
    })
  }

  async setArtwork(playedAt: number, artworkURL: string): Promise<boolean> {
    return this.enqueue(async () => {
      const match = this.findByPlayedAt(playedAt)
      if (!match) return false
      await fs.appendFile(this.playsPath, JSON.stringify({ art: [match.playedAt, artworkURL] }) + '\n')
      match.artwork = artworkURL
      return true
    })
  }

  async setMeta(key: string, value: string | null): Promise<void> {
    return this.enqueue(async () => {
      if (value === null) this.meta.delete(key)
      else this.meta.set(key, value)
      // Written beside the real file and renamed over it, so a crash leaves
      // either the old settings or the new ones and never half of each.
      const tmp = this.metaPath + '.tmp'
      await fs.writeFile(tmp, JSON.stringify(Object.fromEntries(this.meta), null, 2))
      await fs.rename(tmp, this.metaPath)
    })
  }

  async initMeta(key: string, value: string): Promise<string> {
    const existing = this.meta.get(key)
    if (existing !== undefined) return existing
    await this.setMeta(key, value)
    return value
  }
}

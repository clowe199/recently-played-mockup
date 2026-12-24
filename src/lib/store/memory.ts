import {
  DEDUPE_WINDOW_MS,
  TOP_N,
  type ArtistTrack,
  type Scrobble,
  type Store,
  type TimeCorrection,
  type Totals,
} from './types'

const norm = (s: string) => s.trim().toLowerCase()

/**
 * Everything held in one array, newest first.
 *
 * On its own this is the last-resort store: it is what you get on a host with
 * no database and no writable disk, and it forgets everything on restart. The
 * file store extends it and adds the part that makes it durable.
 *
 * A personal listening history is tens of thousands of rows at most, so the
 * queries below scan the array rather than keep indexes.
 */
export class MemoryStore implements Store {
  readonly kind: 'file' | 'memory' = 'memory'
  readonly persistent: boolean = false

  protected plays: Scrobble[] = []
  protected meta = new Map<string, string>()
  private cachedTotals: Totals | null = null

  /**
   * Dedupe is not optional politeness. stylo retries a scrobble whose network
   * call failed, and its Recover flow resubmits older plays it thinks were
   * missed — so the same play genuinely does arrive twice.
   */
  protected sameListen(s: { name: string; artist: string; playedAt: number }, except?: Scrobble) {
    const name = norm(s.name)
    const artist = norm(s.artist)
    return this.plays.find(
      (p) =>
        p !== except &&
        Math.abs(p.playedAt - s.playedAt) < DEDUPE_WINDOW_MS &&
        norm(p.name) === name &&
        norm(p.artist) === artist,
    )
  }

  protected insert(s: Scrobble): void {
    // Newest first. Halving the range finds the place quickly even for an
    // import of years of old plays.
    let lo = 0
    let hi = this.plays.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.plays[mid].playedAt > s.playedAt) lo = mid + 1
      else hi = mid
    }
    this.plays.splice(lo, 0, s)
    this.cachedTotals = null
  }

  protected findByPlayedAt(playedAt: number): Scrobble | undefined {
    return this.plays.find((p) => Math.abs(p.playedAt - playedAt) < DEDUPE_WINDOW_MS)
  }

  protected findExact(name: string, artist: string, playedAt: number): Scrobble | undefined {
    const n = norm(name)
    const a = norm(artist)
    return this.plays.find((p) => p.playedAt === playedAt && norm(p.name) === n && norm(p.artist) === a)
  }

  protected take(play: Scrobble): void {
    this.plays = this.plays.filter((p) => p !== play)
    this.cachedTotals = null
  }

  /** Changes a play's time in place in the list's order. */
  protected move(play: Scrobble, to: number, durationMs: number | null): void {
    this.take(play)
    play.playedAt = to
    if (durationMs) play.durationMs = durationMs
    delete play.estimated
    this.insert(play)
  }

  async addScrobble(s: Scrobble): Promise<boolean> {
    return (await this.addScrobbles([s])) > 0
  }

  async addScrobbles(plays: Scrobble[]): Promise<number> {
    let added = 0
    for (const s of plays) {
      const same = this.sameListen(s)
      if (!same) {
        this.insert(s)
        added++
      } else if (same.estimated && !s.estimated) {
        // The real play confirms the estimate, which can no longer be undone.
        delete same.estimated
      }
    }
    return added
  }

  async correctTime(c: TimeCorrection): Promise<'updated' | 'removed' | 'none'> {
    const play = this.findExact(c.name, c.artist, c.from)
    if (!play) return 'none'
    if (this.sameListen({ name: c.name, artist: c.artist, playedAt: c.to }, play)) {
      this.take(play)
      return 'removed'
    }
    this.move(play, c.to, c.durationMs)
    return 'updated'
  }

  async removeEstimated(name: string, artist: string, playedAt: number): Promise<boolean> {
    const play = this.findExact(name, artist, playedAt)
    if (!play?.estimated) return false
    this.take(play)
    return true
  }

  async setArtwork(playedAt: number, artworkURL: string): Promise<boolean> {
    const match = this.findByPlayedAt(playedAt)
    if (!match) return false
    match.artwork = artworkURL
    return true
  }

  async recent(limit: number): Promise<Scrobble[]> {
    return limit <= 0 ? [] : this.plays.slice(0, limit)
  }

  async totals(): Promise<Totals> {
    if (this.cachedTotals) return this.cachedTotals

    const artists = new Map<string, { name: string; plays: number }>()
    const tracks = new Map<string, { name: string; artist: string; plays: number }>()
    let ms = 0
    let first: number | null = null

    for (const p of this.plays) {
      ms += p.durationMs
      if (first === null || p.playedAt < first) first = p.playedAt

      const a = norm(p.artist)
      const artist = artists.get(a)
      if (artist) artist.plays++
      else artists.set(a, { name: p.artist, plays: 1 })

      const t = `${norm(p.name)}\u0000${a}`
      const track = tracks.get(t)
      if (track) track.plays++
      else tracks.set(t, { name: p.name, artist: p.artist, plays: 1 })
    }

    const byPlays = <T extends { plays: number; name: string }>(a: T, b: T) =>
      b.plays - a.plays || a.name.localeCompare(b.name)

    this.cachedTotals = {
      totalTracks: this.plays.length,
      uniqueTracks: tracks.size,
      uniqueArtists: artists.size,
      totalMinutes: Math.round(ms / 60_000),
      firstScrobbleAt: first,
      topArtists: [...artists.values()].sort(byPlays).slice(0, TOP_N),
      topTracks: [...tracks.values()].sort(byPlays).slice(0, TOP_N),
    }
    return this.cachedTotals
  }

  async trackPlays(title: string, artist: string): Promise<number[]> {
    const t = norm(title)
    const a = norm(artist)
    return this.plays
      .filter((p) => norm(p.name) === t && norm(p.artist) === a)
      .map((p) => p.playedAt)
  }

  async artistTracks(artist: string): Promise<ArtistTrack[]> {
    const a = norm(artist)
    const byTitle = new Map<string, ArtistTrack>()
    for (const p of this.plays) {
      if (norm(p.artist) !== a) continue
      const key = norm(p.name)
      const row = byTitle.get(key)
      if (row) {
        row.plays++
        row.firstPlayedAt = Math.min(row.firstPlayedAt, p.playedAt)
        row.lastPlayedAt = Math.max(row.lastPlayedAt, p.playedAt)
      } else {
        byTitle.set(key, { title: p.name, plays: 1, firstPlayedAt: p.playedAt, lastPlayedAt: p.playedAt })
      }
    }
    return [...byTitle.values()].sort((x, y) => y.plays - x.plays || x.title.localeCompare(y.title))
  }

  async getMeta(key: string): Promise<string | null> {
    return this.meta.get(key) ?? null
  }

  async setMeta(key: string, value: string | null): Promise<void> {
    if (value === null) this.meta.delete(key)
    else this.meta.set(key, value)
  }

  async initMeta(key: string, value: string): Promise<string> {
    const existing = this.meta.get(key)
    if (existing !== undefined) return existing
    await this.setMeta(key, value)
    return value
  }
}

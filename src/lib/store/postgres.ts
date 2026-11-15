import { Pool } from 'pg'
import {
  DEDUPE_WINDOW_MS,
  TOP_N,
  type ArtistTrack,
  type Scrobble,
  type Store,
  type Totals,
} from './types'

/**
 * Postgres, for hosts where the disk does not last: Vercel (with the Neon
 * database its deploy button creates) and anywhere else that hands you a
 * DATABASE_URL. The tables are created on first use, so there is no migration
 * step to run and nothing to paste into a SQL console.
 */
export class PostgresStore implements Store {
  readonly kind = 'postgres' as const
  readonly persistent = true

  private constructor(private readonly pool: Pool) {}

  static async open(connectionString: string): Promise<PostgresStore> {
    // Serverless hosts run many small instances, each with its own pool, so
    // each one stays small or the database runs out of connections.
    const pool = new Pool({ connectionString, max: 3, idleTimeoutMillis: 10_000 })
    const schema = `
      CREATE TABLE IF NOT EXISTS scrobbles (
        id          BIGSERIAL PRIMARY KEY,
        name        TEXT   NOT NULL,
        artist      TEXT   NOT NULL,
        album       TEXT,
        artwork     TEXT,
        played_at   BIGINT NOT NULL,
        duration_ms BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS scrobbles_played_at_idx ON scrobbles (played_at DESC);
      CREATE INDEX IF NOT EXISTS scrobbles_artist_idx ON scrobbles (lower(artist));
      CREATE TABLE IF NOT EXISTS stylo_meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `
    try {
      await pool.query(schema)
    } catch {
      // Two instances starting together can both try to create the tables
      // and one loses the race. By the second attempt they exist.
      await new Promise((r) => setTimeout(r, 400))
      await pool.query(schema)
    }
    return new PostgresStore(pool)
  }

  async addScrobble(s: Scrobble): Promise<boolean> {
    // One statement, so the duplicate check and the insert cannot be split by
    // another request arriving between them.
    const res = await this.pool.query(
      `INSERT INTO scrobbles (name, artist, album, artwork, played_at, duration_ms)
       SELECT $1, $2, $3, $4, $5, $6
       WHERE NOT EXISTS (
         SELECT 1 FROM scrobbles
         WHERE lower(name) = lower($1) AND lower(artist) = lower($2)
           AND abs(played_at - $5::bigint) < $7
       )`,
      [s.name, s.artist, s.album, s.artwork, s.playedAt, s.durationMs, DEDUPE_WINDOW_MS],
    )
    return (res.rowCount ?? 0) > 0
  }

  async setArtwork(playedAt: number, artworkURL: string): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE scrobbles SET artwork = $2
       WHERE id = (
         SELECT id FROM scrobbles
         WHERE abs(played_at - $1::bigint) < $3
         ORDER BY abs(played_at - $1::bigint) LIMIT 1
       )`,
      [playedAt, artworkURL, DEDUPE_WINDOW_MS],
    )
    return (res.rowCount ?? 0) > 0
  }

  async recent(limit: number): Promise<Scrobble[]> {
    if (limit <= 0) return []
    const res = await this.pool.query(
      `SELECT name, artist, album, artwork, played_at, duration_ms
       FROM scrobbles ORDER BY played_at DESC LIMIT $1`,
      [limit],
    )
    return res.rows.map((r) => ({
      name: r.name,
      artist: r.artist,
      album: r.album,
      artwork: r.artwork,
      playedAt: Number(r.played_at),
      durationMs: Number(r.duration_ms),
    }))
  }

  async totals(): Promise<Totals> {
    const [sum, artists, tracks] = await Promise.all([
      this.pool.query(
        `SELECT count(*)                         AS total,
                count(DISTINCT lower(artist))    AS artists,
                coalesce(sum(duration_ms), 0)    AS ms,
                min(played_at)                   AS first,
                (SELECT count(*) FROM (
                   SELECT 1 FROM scrobbles GROUP BY lower(name), lower(artist)
                 ) t)                            AS tracks
         FROM scrobbles`,
      ),
      this.pool.query(
        `SELECT min(artist) AS name, count(*) AS plays
         FROM scrobbles GROUP BY lower(artist)
         ORDER BY plays DESC, name LIMIT $1`,
        [TOP_N],
      ),
      this.pool.query(
        `SELECT min(name) AS name, min(artist) AS artist, count(*) AS plays
         FROM scrobbles GROUP BY lower(name), lower(artist)
         ORDER BY plays DESC, name LIMIT $1`,
        [TOP_N],
      ),
    ])

    const row = sum.rows[0]
    return {
      totalTracks: Number(row.total),
      uniqueTracks: Number(row.tracks),
      uniqueArtists: Number(row.artists),
      totalMinutes: Math.round(Number(row.ms) / 60_000),
      firstScrobbleAt: row.first === null ? null : Number(row.first),
      topArtists: artists.rows.map((r) => ({ name: r.name, plays: Number(r.plays) })),
      topTracks: tracks.rows.map((r) => ({ name: r.name, artist: r.artist, plays: Number(r.plays) })),
    }
  }

  async trackPlays(title: string, artist: string): Promise<number[]> {
    const res = await this.pool.query(
      `SELECT played_at FROM scrobbles
       WHERE lower(name) = lower($1) AND lower(artist) = lower($2)
       ORDER BY played_at DESC`,
      [title.trim(), artist.trim()],
    )
    return res.rows.map((r) => Number(r.played_at))
  }

  async artistTracks(artist: string): Promise<ArtistTrack[]> {
    const res = await this.pool.query(
      `SELECT min(name) AS title, count(*) AS plays,
              min(played_at) AS first, max(played_at) AS last
       FROM scrobbles WHERE lower(artist) = lower($1)
       GROUP BY lower(name)
       ORDER BY plays DESC, title`,
      [artist.trim()],
    )
    return res.rows.map((r) => ({
      title: r.title,
      plays: Number(r.plays),
      firstPlayedAt: Number(r.first),
      lastPlayedAt: Number(r.last),
    }))
  }

  async getMeta(key: string): Promise<string | null> {
    const res = await this.pool.query('SELECT value FROM stylo_meta WHERE key = $1', [key])
    return res.rows[0]?.value ?? null
  }

  async setMeta(key: string, value: string | null): Promise<void> {
    if (value === null) {
      await this.pool.query('DELETE FROM stylo_meta WHERE key = $1', [key])
      return
    }
    await this.pool.query(
      `INSERT INTO stylo_meta (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, value],
    )
  }

  async initMeta(key: string, value: string): Promise<string> {
    await this.pool.query(
      'INSERT INTO stylo_meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
      [key, value],
    )
    return (await this.getMeta(key)) ?? value
  }
}

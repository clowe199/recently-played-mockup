import { Pool, type PoolClient } from 'pg'
import {
  DEDUPE_WINDOW_MS,
  TOP_N,
  type ArtistTrack,
  type Scrobble,
  type Store,
  type TimeCorrection,
  type Totals,
} from './types'

/** Any fixed number: writes to the plays take turns behind it. */
const WRITE_LOCK = 7_853_961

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
        duration_ms BIGINT NOT NULL,
        estimated   BOOLEAN NOT NULL DEFAULT false
      );
      ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS estimated BOOLEAN NOT NULL DEFAULT false;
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

  /** Several statements that happen together or not at all. */
  private async together<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await work(client)
      await client.query('COMMIT')
      return result
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
  }

  async addScrobble(s: Scrobble): Promise<boolean> {
    return (await this.addScrobbles([s])) > 0
  }

  async addScrobbles(plays: Scrobble[]): Promise<number> {
    return this.together(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [WRITE_LOCK])
      let added = 0
      for (const s of plays) if (await this.add(client, s)) added++
      return added
    })
  }

  private async add(client: PoolClient, s: Scrobble): Promise<boolean> {
    // The lock taken by the caller means a resend that arrives while the first
    // copy is still being stored waits, and then sees it.
    const res = await client.query(
      `INSERT INTO scrobbles (name, artist, album, artwork, played_at, duration_ms, estimated)
       SELECT $1, $2, $3, $4, $5, $6, $8
       WHERE NOT EXISTS (
         SELECT 1 FROM scrobbles
         WHERE lower(name) = lower($1) AND lower(artist) = lower($2)
           AND played_at > $5::bigint - $7 AND played_at < $5::bigint + $7
       )`,
      [s.name, s.artist, s.album, s.artwork, s.playedAt, s.durationMs, DEDUPE_WINDOW_MS, !!s.estimated],
    )
    if ((res.rowCount ?? 0) > 0) return true
    if (!s.estimated) {
      // The real play confirms the estimate, which can no longer be undone.
      await client.query(
        `UPDATE scrobbles SET estimated = false
         WHERE estimated AND lower(name) = lower($1) AND lower(artist) = lower($2)
           AND played_at > $3::bigint - $4 AND played_at < $3::bigint + $4`,
        [s.name, s.artist, s.playedAt, DEDUPE_WINDOW_MS],
      )
    }
    return false
  }

  async correctTime(c: TimeCorrection): Promise<'updated' | 'removed' | 'none'> {
    return this.together(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [WRITE_LOCK])
      const found = await client.query(
        `SELECT id FROM scrobbles
         WHERE lower(name) = lower($1) AND lower(artist) = lower($2) AND played_at = $3
         LIMIT 1 FOR UPDATE`,
        [c.name, c.artist, c.from],
      )
      const id = found.rows[0]?.id
      if (id === undefined) return 'none'
      const real = await client.query(
        `SELECT 1 FROM scrobbles
         WHERE id <> $1 AND lower(name) = lower($2) AND lower(artist) = lower($3)
           AND played_at > $4::bigint - $5 AND played_at < $4::bigint + $5 LIMIT 1`,
        [id, c.name, c.artist, c.to, DEDUPE_WINDOW_MS],
      )
      if (real.rows.length > 0) {
        await client.query('DELETE FROM scrobbles WHERE id = $1', [id])
        return 'removed'
      }
      await client.query(
        `UPDATE scrobbles SET played_at = $2, duration_ms = coalesce($3::bigint, duration_ms), estimated = false
         WHERE id = $1`,
        [id, c.to, c.durationMs],
      )
      return 'updated'
    })
  }

  async removeEstimated(name: string, artist: string, playedAt: number): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM scrobbles
       WHERE estimated AND lower(name) = lower($1) AND lower(artist) = lower($2) AND played_at = $3`,
      [name, artist, playedAt],
    )
    return (res.rowCount ?? 0) > 0
  }

  async setArtwork(playedAt: number, artworkURL: string): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE scrobbles SET artwork = $2
       WHERE id = (
         SELECT id FROM scrobbles
         WHERE played_at > $1::bigint - $3 AND played_at < $1::bigint + $3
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

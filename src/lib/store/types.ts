/**
 * The storage contract. Every route talks to this and nothing else, so a new
 * backend is one file that implements `Store` plus a line in ./index.ts.
 */

export interface Scrobble {
  name: string
  artist: string
  album: string | null
  artwork: string | null
  /** ms since epoch — when the play STARTED */
  playedAt: number
  durationMs: number
  /**
   * stylo worked out roughly when this play happened (Recover found it after
   * the fact). Only plays marked this way can be taken back.
   */
  estimated?: boolean
}

export interface Totals {
  totalTracks: number
  uniqueTracks: number
  uniqueArtists: number
  totalMinutes: number
  firstScrobbleAt: number | null
  topArtists: { name: string; plays: number }[]
  topTracks: { name: string; artist: string; plays: number }[]
}

export interface ArtistTrack {
  title: string
  plays: number
  firstPlayedAt: number
  lastPlayedAt: number
}

export interface TimeCorrection {
  name: string
  artist: string
  /** The time the play was sent with, exactly. */
  from: number
  to: number
  durationMs: number | null
}

export interface Store {
  readonly kind: 'postgres' | 'file' | 'memory'
  /**
   * False when what is written here will not survive a restart. The setup
   * page refuses to hand out a key in that case, because a server that
   * forgets its own key is one stylo can connect to exactly once.
   */
  readonly persistent: boolean

  /** Returns false when this looked like a resend rather than a new play. */
  addScrobble(s: Scrobble): Promise<boolean>
  /** Several at once, in order. Returns how many were new. */
  addScrobbles(plays: Scrobble[]): Promise<number>
  /**
   * Gives a play its real time. Where the real play is already here, the
   * estimate is removed instead, so one listen never counts twice.
   */
  correctTime(c: TimeCorrection): Promise<'updated' | 'removed' | 'none'>
  /** Takes back a play whose time was estimated. Never touches any other. */
  removeEstimated(name: string, artist: string, playedAt: number): Promise<boolean>
  /** Backfills art for a play that arrived before its artwork resolved. */
  setArtwork(playedAt: number, artworkURL: string): Promise<boolean>
  /** Newest first. */
  recent(limit: number): Promise<Scrobble[]>
  /** Lifetime figures, never a recent window. */
  totals(): Promise<Totals>
  /** Every play of one track, as ms timestamps. Matching ignores case. */
  trackPlays(title: string, artist: string): Promise<number[]>
  /** Every track by one artist, most played first. Matching ignores case. */
  artistTracks(artist: string): Promise<ArtistTrack[]>

  /** Small key/value settings: the generated key, the page name, now-playing. */
  getMeta(key: string): Promise<string | null>
  setMeta(key: string, value: string | null): Promise<void>
  /**
   * Writes `value` only if the key is empty and returns whatever is stored
   * afterwards. Two serverless instances starting at once must agree on one
   * generated key, so "set" alone is not enough.
   */
  initMeta(key: string, value: string): Promise<string>
}

/** Two plays of the same track this close together are the same play. */
export const DEDUPE_WINDOW_MS = 60_000

/** How many entries the top-artist and top-track lists carry. */
export const TOP_N = 10

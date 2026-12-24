import type { Scrobble } from '@/lib/store'

/** Reading what stylo sends, the same way in every route that takes a play. */

export function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

export function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * Milliseconds, not seconds. A client sending seconds lands in 1970 and the
 * play quietly sorts to the bottom of your history forever.
 */
export function isMilliseconds(time: number): boolean {
  return time >= 1_000_000_000_000
}

/** The play in `body`, or the reason there is none. */
export function readPlay(body: unknown): Scrobble | { error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const name = str(b.name)
  const artist = str(b.artist)
  const playedAt = num(b.playedAt)
  const durationMs = num(b.durationMs)
  if (!name || !artist || playedAt === null || durationMs === null) {
    return { error: 'name, artist, playedAt and durationMs are required.' }
  }
  if (!isMilliseconds(playedAt)) {
    return { error: 'playedAt must be milliseconds since epoch, not seconds.' }
  }
  return {
    name,
    artist,
    album: str(b.album),
    artwork: str(b.artwork),
    playedAt: Math.round(playedAt),
    durationMs: Math.max(0, Math.round(durationMs)),
    ...(b.timeEstimated === true ? { estimated: true } : {}),
  }
}

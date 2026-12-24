import { NextResponse, type NextRequest } from 'next/server'
import { isAuthorized, authFailureReason } from '@/lib/auth'
import { getStore } from '@/lib/store'

/**
 * PATCH /api/scrobble/artwork — backfill cover art for a play already stored.
 *
 * A track can finish before its artwork URL has resolved, so the scrobble
 * arrives without one and the art follows a moment later. Matched on
 * `playedAt`, which is the only stable identifier the client has for a play.
 */

export const dynamic = 'force-dynamic'

export async function PATCH(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: await authFailureReason() }, { status: 401 })
  }

  let body: { playedAt?: unknown; artworkURL?: unknown }
  try {
    body = (await req.json()) ?? {}
  } catch {
    return NextResponse.json({ error: 'Body must be JSON.' }, { status: 400 })
  }

  const playedAt =
    typeof body.playedAt === 'number' && Number.isFinite(body.playedAt) ? body.playedAt : null
  const artworkURL =
    typeof body.artworkURL === 'string' && body.artworkURL.trim()
      ? body.artworkURL.trim()
      : null

  if (playedAt === null || !artworkURL) {
    return NextResponse.json(
      { error: 'playedAt (ms) and artworkURL are required.' },
      { status: 400 },
    )
  }

  const store = await getStore()
  const updated = await store.setArtwork(Math.round(playedAt), artworkURL)
  // A miss is not an error. The play may predate this store, or have been
  // deduped away — either way there is nothing to repair and nothing broke.
  return NextResponse.json({ success: true, updated })
}

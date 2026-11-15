import { NextResponse, type NextRequest } from 'next/server'
import { getStore } from '@/lib/store'

/**
 * GET /api/apple-music/artist-history?artist=… — every track by one artist,
 * most played first, with when each was first and last heard.
 *
 * An artist with no plays returns an empty `tracks` list. stylo reads that as
 * "no data here" and keeps its own numbers rather than showing a zero.
 */

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const artist = req.nextUrl.searchParams.get('artist')?.trim()
  if (!artist) {
    return NextResponse.json({ error: 'artist is required.' }, { status: 400 })
  }

  const store = await getStore()
  const tracks = await store.artistTracks(artist)

  return NextResponse.json({
    totalPlays: tracks.reduce((sum, t) => sum + t.plays, 0),
    firstPlayedAt: tracks.length ? Math.min(...tracks.map((t) => t.firstPlayedAt)) : null,
    tracks,
  })
}

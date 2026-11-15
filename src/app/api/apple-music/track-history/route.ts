import { NextResponse, type NextRequest } from 'next/server'
import { getStore } from '@/lib/store'

/**
 * GET /api/apple-music/track-history?title=…&artist=… — every play of one track.
 *
 * stylo's Track Details screen reads this to show lifetime plays. Without it
 * the app can only see the last 500 plays kept on the phone.
 *
 * An empty list is a real answer ("never played"), not an error.
 */

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const title = req.nextUrl.searchParams.get('title')?.trim()
  const artist = req.nextUrl.searchParams.get('artist')?.trim()
  if (!title || !artist) {
    return NextResponse.json({ error: 'title and artist are required.' }, { status: 400 })
  }

  const store = await getStore()
  const plays = await store.trackPlays(title, artist)
  return NextResponse.json({ plays: plays.map((playedAt) => ({ playedAt })) })
}

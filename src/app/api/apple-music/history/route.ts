import { NextResponse, type NextRequest } from 'next/server'
import { sampleHistory, sampleStats } from '@/lib/sampleHistory'
import { isDemo } from '@/lib/auth'
import { getStore } from '@/lib/store'

/**
 * GET /api/apple-music/history — the plays, and the lifetime totals.
 *
 * Two readers, one endpoint:
 *
 *   the page   no `limit`: wants recent plays to draw the carousel from.
 *   stylo      `?limit=0`: wants only the totals, for its Stats screen and as
 *              the first half of its connection test.
 *
 * Public on purpose — it is what the public page is made of. Nothing here
 * needs the key; the write endpoints do.
 */

export const dynamic = 'force-dynamic'

/** How many plays the page gets when it does not ask for a number. */
const PAGE_DEFAULT = 300
const MAX = 1000

export async function GET(req: NextRequest) {
  const param = req.nextUrl.searchParams.get('limit')
  const parsed = param === null ? PAGE_DEFAULT : Number.parseInt(param, 10)
  const limit = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), MAX) : PAGE_DEFAULT

  // Sample songs only for the page, and only on a server nobody has connected
  // to. stylo always sends a limit, so it never mistakes them for your stats.
  if (param === null && (await isDemo())) {
    return NextResponse.json({ ...sampleStats, history: sampleHistory, demo: true })
  }

  const store = await getStore()
  const [totals, plays] = await Promise.all([store.totals(), store.recent(limit)])

  return NextResponse.json({
    ...totals,
    // Singular forms, for clients written before the ranked lists existed.
    topArtist: totals.topArtists[0] ?? null,
    topTrack: totals.topTracks[0] ?? null,
    history: plays.map((p) => ({
      name: p.name,
      artist: p.artist,
      // The page groups by album. A play with none is a single, so it
      // stands as its own album rather than piling into a nameless one.
      album: p.album ?? p.name,
      artwork: p.artwork,
      url: null,
      playedAt: p.playedAt,
      durationMs: p.durationMs,
    })),
    demo: false,
  })
}

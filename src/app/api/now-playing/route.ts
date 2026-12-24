import { NextResponse, type NextRequest } from 'next/server'
import { sampleHistory } from '@/lib/sampleHistory'
import { isAuthorized, authFailureReason, isDemo } from '@/lib/auth'
import { getStore } from '@/lib/store'

/**
 * What is playing right now, for the LIVE strip on the page.
 *
 *   POST  stylo sends this as a track starts, and `{ "clear": true }` when
 *         playback pauses or stops.
 *   GET   the page polls this every 15 seconds.
 *
 * Deliberately NOT written to history. A now-playing ping is not a play —
 * the track may be skipped ten seconds later. If it finishes, stylo sends it
 * again through /api/scrobble, which is the endpoint that means "this
 * counted".
 */

export const dynamic = 'force-dynamic'

const NOW_PLAYING = 'now_playing'

// stylo clears the signal when playback stops, but a phone that loses signal
// or runs out of battery never gets to. Past this age the track is assumed to
// be over, so the page cannot claim someone is "live" for a week.
const STALE_AFTER_MS = 12 * 60_000

interface Current {
  name: string
  artist: string
  album: string | null
  artwork: string | null
  setAt: number
}

export async function GET() {
  if (await isDemo()) {
    const top = sampleHistory[0]
    return NextResponse.json({
      track: top
        ? { name: top.name, artist: top.artist, album: top.album, artwork: top.artwork, setAt: Date.now() }
        : null,
    })
  }

  const store = await getStore()
  const raw = await store.getMeta(NOW_PLAYING)
  if (!raw) return NextResponse.json({ track: null })

  try {
    const track = JSON.parse(raw) as Current
    if (Date.now() - track.setAt > STALE_AFTER_MS) return NextResponse.json({ track: null })
    return NextResponse.json({ track })
  } catch {
    return NextResponse.json({ track: null })
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: await authFailureReason() }, { status: 401 })
  }

  let body: { name?: unknown; artist?: unknown; album?: unknown; artwork?: unknown; clear?: unknown }
  try {
    body = (await req.json()) ?? {}
  } catch {
    return NextResponse.json({ error: 'Body must be JSON.' }, { status: 400 })
  }

  const store = await getStore()

  if (body.clear === true) {
    await store.setMeta(NOW_PLAYING, null)
    return NextResponse.json({ success: true })
  }

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const artist = typeof body.artist === 'string' ? body.artist.trim() : ''
  if (!name || !artist) {
    return NextResponse.json({ error: 'name and artist are required.' }, { status: 400 })
  }

  const current: Current = {
    name,
    artist,
    album: typeof body.album === 'string' && body.album.trim() ? body.album.trim() : null,
    artwork: typeof body.artwork === 'string' && body.artwork.trim() ? body.artwork.trim() : null,
    setAt: Date.now(),
  }
  await store.setMeta(NOW_PLAYING, JSON.stringify(current))
  return NextResponse.json({ success: true })
}

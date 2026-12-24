import { NextResponse, type NextRequest } from 'next/server'
import { isAuthorized, authFailureReason } from '@/lib/auth'
import { readPlay } from '@/lib/play'
import { getStore, type Scrobble } from '@/lib/store'

/**
 * POST /api/scrobble/batch — receive many plays at once.
 *
 * For sending years of imported history, which one at a time is tens of
 * thousands of requests. stylo sends 200 to a request.
 */

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MOST = 1000

export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: await authFailureReason() }, { status: 401 })
  }

  let body: { plays?: unknown } | null
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Body must be JSON.' }, { status: 400 })
  }

  const sent = body?.plays
  if (!Array.isArray(sent)) {
    return NextResponse.json({ error: 'plays must be a list.' }, { status: 400 })
  }
  if (sent.length > MOST) {
    return NextResponse.json({ error: `Send at most ${MOST} plays at a time.` }, { status: 413 })
  }

  // All or nothing: stylo marks every play in the request as sent, so one
  // that was quietly dropped would never be sent again.
  const plays: Scrobble[] = []
  for (const [index, item] of sent.entries()) {
    const play = readPlay(item)
    if ('error' in play) {
      return NextResponse.json({ error: `Play ${index}: ${play.error}` }, { status: 400 })
    }
    plays.push(play)
  }

  const inserted = await (await getStore()).addScrobbles(plays)
  return NextResponse.json({ success: true, inserted })
}

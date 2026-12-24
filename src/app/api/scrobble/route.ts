import { NextResponse, type NextRequest } from 'next/server'
import { isAuthorized, authFailureReason } from '@/lib/auth'
import { num, readPlay, str } from '@/lib/play'
import { getStore } from '@/lib/store'

/**
 * POST   /api/scrobble — receive one finished play.
 * DELETE /api/scrobble — take back one whose time was only estimated.
 *
 * Contract: docs/stylo-api.md
 */

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: await authFailureReason() }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Body must be JSON.' }, { status: 400 })
  }

  // stylo's connection test relies on this: it posts `{}` and reads a 400 as
  // "the write endpoint exists and my key is right" without storing a play.
  const play = readPlay(body)
  if ('error' in play) return NextResponse.json(play, { status: 400 })

  // `inserted: false` is a success, not an error — it means this was
  // recognised as a resend. stylo shows that as "deduped" rather than a
  // failure, so answering honestly keeps its log accurate.
  const inserted = await (await getStore()).addScrobble(play)
  return NextResponse.json({ success: true, inserted })
}

export async function DELETE(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: await authFailureReason() }, { status: 401 })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) ?? {}
  } catch {
    return NextResponse.json({ error: 'Body must be JSON.' }, { status: 400 })
  }

  const name = str(body.name)
  const artist = str(body.artist)
  const playedAt = num(body.playedAt)
  if (!name || !artist || playedAt === null) {
    return NextResponse.json({ error: 'name, artist and playedAt are required.' }, { status: 400 })
  }

  const removed = await (await getStore()).removeEstimated(name, artist, playedAt)
  return NextResponse.json({ success: true, removed: removed ? 1 : 0 })
}

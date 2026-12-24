import { NextResponse, type NextRequest } from 'next/server'
import { isAuthorized, authFailureReason } from '@/lib/auth'
import { isMilliseconds, num, str } from '@/lib/play'
import { getStore } from '@/lib/store'

/**
 * PATCH /api/scrobble/time — give a play its real time.
 *
 * Recover can send a play before it knows exactly when it happened. When
 * stylo learns the real time, it corrects the play here instead of sending
 * a second one.
 */

export const dynamic = 'force-dynamic'

export async function PATCH(req: NextRequest) {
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
  const from = num(body.from)
  const to = num(body.to)
  if (!name || !artist || from === null || to === null) {
    return NextResponse.json({ error: 'name, artist, from and to are required.' }, { status: 400 })
  }
  if (!isMilliseconds(to)) {
    return NextResponse.json({ error: 'to must be milliseconds since epoch, not seconds.' }, { status: 400 })
  }

  const duration = num(body.durationMs)
  const result = await (await getStore()).correctTime({
    name,
    artist,
    from: Math.round(from),
    to: Math.round(to),
    durationMs: duration && duration > 0 ? Math.round(duration) : null,
  })
  return NextResponse.json({
    success: true,
    updated: result === 'updated' ? 1 : 0,
    removed: result === 'removed' ? 1 : 0,
  })
}

import { NextResponse } from 'next/server'
import { getSite } from '@/lib/site'

/**
 * GET /api/account — whose server this is.
 *
 * stylo shows this once connected ("Sam's server"). Answers 404 until the
 * page has been given a name, which the app treats as "nothing to show".
 */

export const dynamic = 'force-dynamic'

export async function GET() {
  const { name } = await getSite()
  if (!name) return NextResponse.json({ error: 'No name set.' }, { status: 404 })

  const initials = name
    .split(' ')
    .map((word) => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return NextResponse.json({ name, avatarInitials: initials })
}

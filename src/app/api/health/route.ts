import { NextResponse } from 'next/server'
import { getStore } from '@/lib/store'

/**
 * GET /api/health — is the server up, and where is it keeping plays?
 *
 * For a host's health check, and for you: `persistent: false` is the answer
 * to "why did my history disappear after a redeploy".
 */

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const store = await getStore()
    return NextResponse.json({ ok: true, storage: store.kind, persistent: store.persistent })
  } catch {
    return NextResponse.json({ ok: false, error: 'Storage is unreachable.' }, { status: 503 })
  }
}

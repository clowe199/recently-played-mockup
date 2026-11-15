import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { getStore } from './store'

/**
 * The key stylo and this server share.
 *
 * There are two ways a server gets one, and the first needs nothing from you:
 *
 *   1. It makes its own. The first time /setup is opened on a fresh deploy the
 *      server generates a key, keeps it in its store, and hands it to stylo
 *      through a link. Once stylo has connected, the key is never shown again.
 *   2. You set CRON_SECRET. If that variable exists it wins, nothing is
 *      generated, and /setup never displays a key at all. Use it to bring your
 *      own key, or to replace one you have lost.
 *
 * With no key of either kind, writes are REFUSED rather than waved through. A
 * server that silently accepts anonymous writes to your listening history is
 * a worse default than one that does not work until it is set up.
 */

const KEY = 'key'
const CLAIMED_AT = 'claimed_at'

export type KeySource = 'env' | 'generated' | 'none'

// A generated key never changes once it exists, and "claimed" never goes back
// to false, so both are safe to remember for the life of the process. The
// absence of either is NOT remembered: another instance may create it.
const g = globalThis as unknown as { __styloAuth?: { key?: string; claimed?: boolean } }
const cache = (g.__styloAuth ??= {})

function envKey(): string | null {
  const v = process.env.CRON_SECRET?.trim()
  return v ? v : null
}

export async function currentKey(): Promise<{ key: string | null; source: KeySource }> {
  const env = envKey()
  if (env) return { key: env, source: 'env' }
  if (cache.key) return { key: cache.key, source: 'generated' }

  const store = await getStore()
  const stored = await store.getMeta(KEY)
  if (stored) {
    cache.key = stored
    return { key: stored, source: 'generated' }
  }
  return { key: null, source: 'none' }
}

/**
 * Like `currentKey`, but makes one if there is none. Only the setup page
 * calls this. It returns nothing on a store that cannot remember a key,
 * because a key that is gone after a restart is worse than no key.
 */
export async function ensureKey(): Promise<{ key: string | null; source: KeySource }> {
  const existing = await currentKey()
  if (existing.key) return existing

  const store = await getStore()
  if (!store.persistent) return { key: null, source: 'none' }

  const key = await store.initMeta(KEY, randomBytes(24).toString('hex'))
  cache.key = key
  return { key, source: 'generated' }
}

/** True once stylo has made one authorized request. */
export async function isClaimed(): Promise<boolean> {
  if (cache.claimed) return true
  const store = await getStore()
  if (await store.getMeta(CLAIMED_AT)) cache.claimed = true
  return !!cache.claimed
}

/** Constant-time compare, so a wrong key cannot be guessed a byte at a time. */
function sameSecret(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

/** Bearer check for the write endpoints. */
export async function isAuthorized(req: NextRequest): Promise<boolean> {
  const { key } = await currentKey()
  if (!key) return false

  const header = req.headers.get('authorization') ?? ''
  const prefix = 'Bearer '
  if (!header.startsWith(prefix)) return false
  if (!sameSecret(header.slice(prefix.length).trim(), key)) return false

  // The first authorized request is stylo connecting. From here on the setup
  // page stops showing the key to whoever opens it.
  if (!cache.claimed) {
    const store = await getStore()
    await store.initMeta(CLAIMED_AT, String(Date.now()))
    cache.claimed = true
  }
  return true
}

/** Distinguishes "this server has no key yet" from "you sent the wrong one". */
export async function authFailureReason(): Promise<string> {
  const { key } = await currentKey()
  if (!key) {
    return 'This server has no key yet. Open /setup on it to connect stylo, or set CRON_SECRET.'
  }
  return 'Missing or invalid Authorization: Bearer <key> header.'
}

/**
 * Whether the page should show the bundled sample songs: only on a server
 * nobody has connected to and that holds no plays. The moment stylo connects,
 * the samples are gone for good, even before the first song finishes.
 */
export async function isDemo(): Promise<boolean> {
  if (await isClaimed()) return false
  const store = await getStore()
  return (await store.totals()).totalTracks === 0
}

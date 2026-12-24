import path from 'node:path'
import { FileStore } from './file'
import { MemoryStore } from './memory'
import { PostgresStore } from './postgres'
import type { Store } from './types'

export type { ArtistTrack, Scrobble, Store, TimeCorrection, Totals } from './types'

/**
 * Picks where plays are kept, from what the host offers. Nothing to configure
 * in the common cases:
 *
 *   DATABASE_URL set (Vercel + Neon, Railway Postgres, Supabase…) → Postgres
 *   a disk that lasts (Railway volume, Docker volume, a VPS, a Pi) → a folder
 *   neither                                                       → memory
 *
 * Memory is the honest name for "this will be gone on restart". The setup
 * page says so in plain words rather than pretending to be connected.
 */
export function detectHost(): 'serverless' | 'railway' | 'other' {
  const env = process.env
  if (env.VERCEL || env.NETLIFY || env.AWS_LAMBDA_FUNCTION_NAME) return 'serverless'
  if (env.RAILWAY_PROJECT_ID || env.RAILWAY_ENVIRONMENT || env.RAILWAY_ENVIRONMENT_NAME) return 'railway'
  return 'other'
}

async function open(): Promise<Store> {
  const url =
    process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL
  if (url) return PostgresStore.open(url)

  // Serverless hosts give every instance its own throwaway disk, so writing
  // there would look like it worked and lose everything a minute later.
  if (detectHost() === 'serverless') return new MemoryStore()

  // On Railway a folder only lasts if a volume is mounted, and Railway says
  // where through RAILWAY_VOLUME_MOUNT_PATH. Without one the file store still
  // works for the life of the container, it just is not somewhere to keep
  // anything, and the setup page needs to know that. Everywhere else, a
  // folder on disk is taken at its word.
  const railwayVolume = process.env.RAILWAY_VOLUME_MOUNT_PATH
  const dir = railwayVolume || process.env.DATA_DIR || path.join(process.cwd(), 'data')
  const persistent = detectHost() === 'railway' ? !!railwayVolume : true

  try {
    return await FileStore.open(dir, persistent)
  } catch (err) {
    console.warn(`[store] cannot write to ${dir}, keeping plays in memory only:`, err)
    return new MemoryStore()
  }
}

// On globalThis so every route shares one store, and so `next dev` reloading
// a module does not open a second connection pool each time a file is saved.
const g = globalThis as unknown as { __styloStore?: Promise<Store> }

export function getStore(): Promise<Store> {
  if (!g.__styloStore) {
    g.__styloStore = open().catch((err) => {
      // Do not cache a failed open: a database that was still starting when
      // the first request arrived should be retried on the next one.
      g.__styloStore = undefined
      throw err
    })
  }
  return g.__styloStore
}

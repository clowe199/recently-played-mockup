import { getStore } from './store'

/**
 * The few things that make the page yours, none of which need a code edit.
 *
 *   SITE_NAME     your name. Also settable from /setup, which is where most
 *                 people will do it. The variable wins if both exist.
 *   ACCENT_COLOR  a hex colour like #1db954. Defaults to Apple Music red.
 *   HOME_URL      where the "home" link in the corner goes. Hidden if unset.
 */

export const DEFAULT_ACCENT = '#fc3c44'
const SITE_NAME = 'site_name'

export interface Site {
  /** null until someone gives the page a name */
  name: string | null
  accent: string
  /** "252 60 68" — the form Tailwind needs to apply its own opacity */
  accentRgb: string
  homeUrl: string | null
}

function accent(): { hex: string; rgb: string } {
  const raw = (process.env.ACCENT_COLOR ?? '').trim().replace(/^#/, '')
  const hex = /^[0-9a-f]{6}$/i.test(raw) ? raw : DEFAULT_ACCENT.slice(1)
  const n = parseInt(hex, 16)
  return { hex: `#${hex}`, rgb: `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}` }
}

export function cleanName(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const name = input.replace(/\s+/g, ' ').trim().slice(0, 40)
  return name || null
}

export async function getSite(): Promise<Site> {
  const { hex, rgb } = accent()
  let name = cleanName(process.env.SITE_NAME)
  if (!name) {
    try {
      name = cleanName(await (await getStore()).getMeta(SITE_NAME))
    } catch {
      // The page should still render if the database is briefly unreachable.
    }
  }
  const home = (process.env.HOME_URL ?? '').trim()
  return {
    name,
    accent: hex,
    accentRgb: rgb,
    homeUrl: /^https?:\/\//i.test(home) ? home : null,
  }
}

export async function saveName(name: string | null): Promise<void> {
  await (await getStore()).setMeta(SITE_NAME, name)
}

/** Whether the name comes from the environment, and so cannot be edited here. */
export function nameIsFromEnv(): boolean {
  return !!cleanName(process.env.SITE_NAME)
}

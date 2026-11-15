import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import QRCode from 'qrcode'
import { currentKey, ensureKey, isClaimed } from '@/lib/auth'
import { getSite, nameIsFromEnv } from '@/lib/site'
import { detectHost, getStore } from '@/lib/store'
import { setName } from './actions'
import { CopyRow, WaitForConnection } from './SetupClient'

/**
 * /setup — the one screen between "deployed" and "connected".
 *
 * On a fresh server it makes a key and hands it to stylo through a link (or a
 * QR code, if you are on a computer and stylo is on your phone). After stylo
 * connects, this page stops showing the key to anyone.
 *
 * It is one of four things, in this order of precedence:
 *
 *   no lasting storage   says so, and how to add it on this host
 *   connected            says so, and links to the page
 *   your own key         (CRON_SECRET) gives the address, never the key
 *   a fresh server       the connect link, the QR code and the name field
 */

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Set up · Recently Played',
  robots: { index: false, follow: false },
}

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }

async function requestOrigin(): Promise<{ origin: string; local: boolean }> {
  const h = await headers()
  const host = (h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000').split(',')[0].trim()
  const local = /^(localhost|127\.|\[::1\])/.test(host)
  const proto = (h.get('x-forwarded-proto') ?? (local ? 'http' : 'https')).split(',')[0].trim()
  return { origin: `${proto}://${host}`, local }
}

function storageHelp(): { where: string; steps: string } {
  switch (detectHost()) {
    case 'serverless':
      return {
        where: 'On Vercel',
        steps:
          'open this project, go to Storage, create a Neon Postgres database and connect it to the project. Then redeploy.',
      }
    case 'railway':
      return {
        where: 'On Railway',
        steps: 'right-click this service, choose Attach Volume, and mount it at /data. Railway redeploys by itself.',
      }
    default:
      return {
        where: 'On your own host',
        steps:
          'set DATA_DIR to a folder that survives restarts, or DATABASE_URL to a Postgres database. Then restart.',
      }
  }
}

export default async function SetupPage() {
  const [{ origin, local }, store, claimed, site] = await Promise.all([
    requestOrigin(),
    getStore(),
    isClaimed(),
    getSite(),
  ])

  // A key is only ever made here, and only while nobody has connected.
  const { key, source } = claimed ? await currentKey() : await ensureKey()
  const plays = (await store.totals()).totalTracks

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        <p className="text-[10px] uppercase tracking-[0.25em] text-accent mb-3" style={MONO}>
          Recently Played · Setup
        </p>

        {!store.persistent ? (
          <NoStorage />
        ) : claimed ? (
          <Connected plays={plays} storage={store.kind} />
        ) : (
          <Connect
            origin={origin}
            local={local}
            secret={source === 'generated' ? key : null}
            name={site.name}
            nameLocked={nameIsFromEnv()}
          />
        )}
      </div>
    </main>
  )
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h1 className="font-black leading-[0.95] tracking-[-0.03em] text-white text-[2.1rem] mb-3">{children}</h1>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 mb-3">{children}</section>
  )
}

function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2.5 text-[15px] font-bold text-white mb-1.5">
      <span
        className="inline-flex w-5 h-5 items-center justify-center rounded-full bg-accent text-[10px] text-white"
        style={MONO}
      >
        {n}
      </span>
      {children}
    </h2>
  )
}

function NoStorage() {
  const help = storageHelp()
  return (
    <>
      <Heading>One thing missing</Heading>
      <p className="text-[14px] leading-relaxed text-white/60 mb-6">
        This server has nowhere lasting to keep your plays, so anything stylo sent would be gone the next
        time it restarts. Add storage and this page turns into the connect screen.
      </p>
      <Card>
        <p className="text-[14px] leading-relaxed text-white/80">
          <span className="font-bold text-white">{help.where}:</span> {help.steps}
        </p>
      </Card>
      <PreviewLink>See the page with sample songs</PreviewLink>
    </>
  )
}

function Connected({ plays, storage }: { plays: number; storage: string }) {
  return (
    <>
      <Heading>Connected</Heading>
      <p className="text-[14px] leading-relaxed text-white/60 mb-6">
        stylo is sending its plays here.{' '}
        {plays === 0
          ? 'Finish a song and it appears on your page.'
          : `${plays.toLocaleString('en')} ${plays === 1 ? 'play' : 'plays'} kept so far.`}
      </p>
      <Link
        href="/music"
        className="block text-center rounded-xl bg-accent px-5 py-3.5 text-[15px] font-bold text-white hover:opacity-90 transition-opacity mb-6"
      >
        Open your page
      </Link>
      <p className="text-[12px] leading-relaxed text-white/40">
        Plays are kept in {storage === 'postgres' ? 'your Postgres database' : 'a folder on this server'}. The
        key is no longer shown here. If you lose it, set <code style={MONO}>CRON_SECRET</code> to a new one on
        this server and enter the same value in stylo.
      </p>
    </>
  )
}

async function Connect({
  origin,
  local,
  secret,
  name,
  nameLocked,
}: {
  origin: string
  local: boolean
  /** null when the key is your own CRON_SECRET, which is never displayed */
  secret: string | null
  name: string | null
  nameLocked: boolean
}) {
  const params = new URLSearchParams({ url: origin })
  if (secret) params.set('key', secret)
  const link = `stylo://connect?${params.toString()}`
  const qr = await QRCode.toString(link, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#0a0a0f', light: '#ffffff' },
  })

  return (
    <>
      <Heading>Connect stylo</Heading>
      <p className="text-[14px] leading-relaxed text-white/60 mb-6">
        This is your music page. Connect the stylo app and everything you play shows up here.
      </p>

      {local && (
        <p className="rounded-xl border border-white/[0.08] px-4 py-3 text-[12px] leading-relaxed text-white/55 mb-3">
          You are on a local address, which an iPhone cannot reach. Deploy this first, or open it through your
          computer&rsquo;s network address.
        </p>
      )}

      <Card>
        <StepTitle n={1}>Name your page</StepTitle>
        {nameLocked ? (
          <p className="text-[13px] text-white/55">
            Called <span className="text-white">{name}</span>, from SITE_NAME.
          </p>
        ) : (
          <>
            <p className="text-[13px] text-white/55 mb-3">Optional. Your first initial becomes the mark in the corner.</p>
            <form action={setName} className="flex gap-2">
              <input
                name="name"
                defaultValue={name ?? ''}
                maxLength={40}
                placeholder="Your name"
                autoComplete="given-name"
                aria-label="Your name"
                className="flex-1 min-w-0 rounded-lg bg-black/40 border border-white/[0.1] px-3 py-2 text-[14px] text-white placeholder:text-white/25 outline-none focus:border-accent"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg border border-white/[0.12] px-4 text-[13px] font-bold text-white/80 hover:border-white/25 hover:text-white transition-colors"
              >
                {name ? 'Saved' : 'Save'}
              </button>
            </form>
          </>
        )}
      </Card>

      <Card>
        <StepTitle n={2}>Open it in stylo</StepTitle>
        <p className="text-[13px] text-white/55 mb-4">
          {secret
            ? 'On the iPhone with stylo, tap the button. On a computer, point the iPhone camera at the code.'
            : 'This server uses the key you set as CRON_SECRET, so the link carries the address only. stylo will ask for the key.'}
        </p>
        <a
          href={link}
          className="block text-center rounded-xl bg-accent px-5 py-3.5 text-[15px] font-bold text-white hover:opacity-90 transition-opacity"
        >
          Connect stylo
        </a>
        <div
          className="mx-auto mt-4 w-44 rounded-xl bg-white p-2 [&>svg]:block [&>svg]:w-full [&>svg]:h-auto"
          role="img"
          aria-label="QR code that opens stylo and connects it to this server"
          dangerouslySetInnerHTML={{ __html: qr }}
        />
      </Card>

      <details className="rounded-2xl border border-white/[0.08] px-5 py-4 mb-4 group">
        <summary className="cursor-pointer text-[13px] text-white/60 hover:text-white/80 transition-colors">
          Or enter it by hand
        </summary>
        <div className="mt-4 space-y-4">
          <p className="text-[12px] text-white/45">In stylo: Settings, Connections, Your server.</p>
          <CopyRow label="Address" value={origin} />
          {secret && <CopyRow label="Private key" value={secret} />}
        </div>
      </details>

      <WaitForConnection />

      {secret && (
        <p className="text-[12px] leading-relaxed text-white/35 mt-4">
          The key is shown here until stylo connects, then never again. Connect before sharing this address.
        </p>
      )}
      <PreviewLink>See the page with sample songs</PreviewLink>
    </>
  )
}

function PreviewLink({ children }: { children: React.ReactNode }) {
  return (
    <Link
      href="/music"
      className="inline-block mt-6 text-[11px] uppercase tracking-[0.2em] text-white/35 hover:text-white/60 transition-colors"
      style={MONO}
    >
      {children} &rarr;
    </Link>
  )
}

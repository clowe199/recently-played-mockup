# Where plays are kept, and other data sources

With stylo connected there is nothing to wire up: the app sends plays, the
server keeps them, the page shows them. This guide is for two other cases.
You want to know where your history physically lives, or you want the page
without stylo, fed from Last.fm or a Spotify export.

---

## Where plays are kept

[`src/lib/store/`](../src/lib/store) picks a backend from what the host offers:

| The host has | Backend | File |
| --- | --- | --- |
| `DATABASE_URL` | Postgres. Tables are created on first use. | `postgres.ts` |
| A disk that lasts | A folder: `plays.jsonl` and `meta.json` | `file.ts` |
| Neither | Memory. Gone on restart, and the setup screen says so. | `memory.ts` |

The folder is `DATA_DIR`, or a Railway volume's mount path, or `data/` next to
the code. `plays.jsonl` is one JSON object per line, so it can be read,
searched and backed up with ordinary tools.

To add a backend (SQLite, Redis, anything), implement the `Store` interface in
[`types.ts`](../src/lib/store/types.ts) and add a line to `open()` in
[`index.ts`](../src/lib/store/index.ts). No route needs to change.

To move hosts, copy the folder, or dump and restore the two Postgres tables
(`scrobbles` and `stylo_meta`).

---

## Using a different source instead of stylo

The page reads one endpoint. Make `GET /api/apple-music/history` return your
data in the shape below and the page works, wherever the data comes from. The
recipes that follow each replace the body of
[`src/app/api/apple-music/history/route.ts`](../src/app/api/apple-music/history/route.ts).

---

## The contract

```ts
// GET /api/apple-music/history
{
  totalTracks:   number,    // lifetime play count
  uniqueTracks:  number,
  uniqueArtists: number,
  totalMinutes:  number,    // total listening time, in minutes
  history: [
    {
      name:        string,
      artist:      string,
      album:       string,
      artwork:     string | null,   // full https URL or null
      url:         string | null,   // open-in-X link, or null
      playedAt:    number,          // ms since epoch
      durationMs?: number,          // optional
    },
    // ...however many entries you want; ~200 is a reasonable cap
  ]
}
```

Order by `playedAt` descending. Anything older than the last ~200 plays is
ignored by the carousel anyway.

> **Don't have artwork URLs?** Set `artwork: null`. The page falls back
> to iTunes Search to look up cover art by title + artist. It's slower
> the first time but it works, and the lookup is debounced and cached.

---

## Recipe: Last.fm

If you already have a Last.fm account, this is the lowest-effort wiring.
Last.fm has a public API that doesn't require user auth for read access.

```ts
// src/app/api/apple-music/history/route.ts
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const LASTFM_USER = 'your-username'
const LASTFM_KEY  = process.env.LASTFM_API_KEY!

export async function GET() {
  const url = new URL('https://ws.audioscrobbler.com/2.0/')
  url.searchParams.set('method', 'user.getrecenttracks')
  url.searchParams.set('user',   LASTFM_USER)
  url.searchParams.set('api_key', LASTFM_KEY)
  url.searchParams.set('limit',  '200')
  url.searchParams.set('format', 'json')

  const res  = await fetch(url, { next: { revalidate: 60 } })
  const data = await res.json()
  const raw  = data?.recenttracks?.track ?? []

  const history = raw
    .filter((t: any) => !t['@attr']?.nowplaying) // drop the "now playing" entry
    .map((t: any) => ({
      name:     t.name,
      artist:   t.artist['#text'],
      album:    t.album['#text'] || '',
      artwork:  pickArtwork(t.image),
      url:      t.url,
      playedAt: Number(t.date?.uts ?? Math.floor(Date.now() / 1000)) * 1000,
    }))

  return NextResponse.json({
    totalTracks:   Number(data.recenttracks?.['@attr']?.total ?? history.length),
    uniqueTracks:  new Set(history.map((h: any) => `${h.name}|${h.artist}`)).size,
    uniqueArtists: new Set(history.map((h: any) => h.artist)).size,
    totalMinutes:  0, // Last.fm doesn't return total duration; leave at 0 or estimate
    history,
  })
}

function pickArtwork(images: any[]): string | null {
  const large = images?.find(i => i.size === 'extralarge') ?? images?.[images.length - 1]
  const url = large?.['#text']
  return url && !url.includes('2a96cbd8b46e442fc41c2b86b821562f') ? url : null
}
```

Get an API key at <https://www.last.fm/api/account/create>. It's free and
takes about thirty seconds.

---

## Recipe: Spotify export

If you've got a Spotify extended streaming history export (the JSON files
they send you on request), it's a static file. Drop it in `public/` (or
better, `src/data/`) and read it directly:

```ts
import { NextResponse } from 'next/server'
import spotifyData from '@/data/spotify-history.json'

export async function GET() {
  const history = spotifyData
    .filter((p: any) => p.master_metadata_track_name)
    .sort((a: any, b: any) => +new Date(b.ts) - +new Date(a.ts))
    .slice(0, 200)
    .map((p: any) => ({
      name:       p.master_metadata_track_name,
      artist:     p.master_metadata_album_artist_name,
      album:      p.master_metadata_album_album_name,
      artwork:    null, // Spotify export doesn't include CDN URLs; let iTunes lookup fill in
      url:        p.spotify_track_uri
                    ? `https://open.spotify.com/track/${p.spotify_track_uri.split(':').pop()}`
                    : null,
      playedAt:   +new Date(p.ts),
      durationMs: p.ms_played,
    }))

  return NextResponse.json({
    totalTracks:   spotifyData.length,
    uniqueTracks:  new Set(history.map(h => `${h.name}|${h.artist}`)).size,
    uniqueArtists: new Set(history.map(h => h.artist)).size,
    totalMinutes:  Math.round(spotifyData.reduce((s: number, p: any) => s + p.ms_played, 0) / 60000),
    history,
  })
}
```

You can request your full streaming history at
<https://www.spotify.com/account/privacy/> (it can take up to 30 days for
the extended one).

---

## A note on caching

If you're hitting a slow data source, wrap your handler in
[`unstable_cache`](https://nextjs.org/docs/app/api-reference/functions/unstable_cache)
or use `next: { revalidate: 60 }` on your `fetch` calls. The page itself
already polls the history endpoint every 45 seconds in the background, so
keep your cache window shorter than that for the polls to actually pick up
new scrobbles.

---

## What about now-playing?

[`src/app/api/now-playing/route.ts`](../src/app/api/now-playing/route.ts)
already handles it for stylo. If your source has no live signal, leave it
alone: with nothing posted to it, it returns `{ track: null }` and the LIVE
strip does not show.

---

## You're done

Once your `history` endpoint returns real data, every other surface — the
carousel, the stats, the detail panel, the previews — just works. Nothing
else needs to change.

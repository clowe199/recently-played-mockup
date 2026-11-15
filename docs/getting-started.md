# Getting started

Five minutes from clone to "oh, that's cool."

## The shortest path

```bash
git clone https://github.com/clowe199/recently-played-mockup
cd recently-played-mockup
npm install
npm run dev
```

Open <http://localhost:3000>. A server nobody has connected to opens on the
setup screen; follow **See the page with sample songs** to reach `/music`. You
should see a 3D album carousel, a stats strip, and a now-playing row at the
top. The albums are clickable. The arrow keys work. Click the center album to
expand the detail panel.

If that worked, you're done with setup. To put your own listening on it,
[deploy it](deploy.md) and connect stylo. A phone cannot reach `localhost`.

## What's actually running

1. **`/music`** — the page. Loads `/api/apple-music/history` on mount and
   again every 45 seconds.
2. **`/setup`** — connects the [stylo](https://github.com/clowe199/CloweScrobbler)
   app. Shown first on a server nobody has connected to.
3. **`/api/scrobble`** and friends — where stylo sends plays. The full list is
   in [stylo-api.md](./stylo-api.md).
4. **`/api/apple-music/history`** — what the page reads. It returns your plays
   from the store, or the sample songs in `src/lib/sampleHistory.ts` while the
   server is unconnected and empty.
5. **`/api/apple-music/search`** — a proxy to the public iTunes Search API.
   Powers artwork fallbacks and the 30-second previews. No key needed.

Locally, plays are kept in a `data/` folder next to the code. Delete it to
start over.

## Seeing your own data locally

Open `/setup`, expand **Or enter it by hand**, and copy the key. Then send a
play the way stylo would:

```bash
curl -X POST http://localhost:3000/api/scrobble \
  -H "Authorization: Bearer PASTE_THE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Dreams","artist":"Fleetwood Mac","album":"Rumours","durationMs":257000,"playedAt":'"$(date +%s)"'000}'
```

Reload `/music`. The sample songs are gone and yours is there. That request
also counts as stylo connecting, so the setup screen now reads "Connected"
and no longer shows the key.

## What the page reads

The history endpoint returns a JSON object shaped like this:

```ts
{
  totalTracks:   number,    // lifetime play count
  uniqueTracks:  number,
  uniqueArtists: number,
  totalMinutes:  number,    // total listening time, in minutes
  history: [
    {
      name:      string,
      artist:    string,
      album:     string,
      artwork:   string | null,   // full CDN URL or null
      url:       string | null,   // open-in-Apple-Music link, or null
      playedAt:  number,          // ms since epoch
      durationMs?: number,
    },
    // ...up to a few hundred entries
  ]
}
```

That is everything the page needs. The same endpoint also returns the top
artists and tracks that stylo's Stats screen uses.

> **Tip.** The `artwork` field can be `null`. The page will look up cover
> art via iTunes Search automatically. So you don't need to track artwork
> URLs in your data layer if you don't want to — just provide accurate
> title + artist + album and the rest fills in.

## Now what

Pick a path:

- **You want to make it look like yours.** Head to [Customize](customize.md) —
  swap the accent color, the typography, the copy. Twenty minutes of work
  to fully rebrand.
- **You want your listening on it.** Head to [Deploy](deploy.md), then
  connect stylo from the setup screen.
- **You do not use stylo.** [Other data sources](data-sources.md) has recipes
  for Last.fm and Spotify exports.
- **You want to ship it.** Head to [Deploy](deploy.md) — one-click options
  and bare-metal instructions.

If you're not sure: do the customize pass first. It's cheap, it's satisfying,
and it makes the rest of the work feel less hypothetical.

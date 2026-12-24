# The stylo API contract

What the [stylo](https://github.com/clowe199/CloweScrobbler) iOS app expects
from a server you point it at.

## What this repo implements

| stylo calls | this repo |
| --- | --- |
| `POST /api/scrobble` | ✅ receives plays, de-duplicated |
| `POST /api/scrobble/batch` | ✅ up to 1,000 plays at once |
| `PATCH /api/scrobble/time` | ✅ |
| `DELETE /api/scrobble` | ✅ estimated plays only |
| `PATCH /api/scrobble/artwork` | ✅ |
| `POST /api/now-playing` | ✅ including `{"clear": true}` |
| `GET /api/apple-music/history` | ✅ lifetime totals and recent plays |
| `GET /api/apple-music/track-history` | ✅ |
| `GET /api/apple-music/artist-history` | ✅ |
| `GET /api/account` | ✅ once the page has a name |
| `POST /api/live-activity` | ❌ |
| `POST /api/live-activity/end` | ❌ |

`live-activity` is only for pushing Lock Screen updates while the app is
suspended, which needs an Apple push key on the server. Without it stylo
updates the activity itself whenever it is awake, and treats the 404 as "not
supported" rather than an error.

Plays are kept in Postgres or in a folder, whichever the host provides. See
[data-sources.md](./data-sources.md#where-plays-are-kept).

## Authentication

Every request from stylo carries the shared key as a bearer token:

```
Authorization: Bearer <key>
Content-Type: application/json
```

The write endpoints (`POST`, `PATCH` and `DELETE`) require it and answer `401` without
it. The read endpoints are public, because they are what the public page is
drawn from.

The key is one of two things:

- **Generated.** A fresh server makes its own the first time `/setup` is
  opened and hands it to stylo through the `stylo://connect?url=…&key=…` link
  on that screen. This is the default.
- **`CRON_SECRET`.** If that variable is set it is the key, and nothing is
  generated or displayed.

Timestamps are **Unix milliseconds** throughout, as `Int64`.

---

## `POST /api/scrobble`

The one that matters. Called once per completed play.

```jsonc
{
  "name":       "Victorious",          // required
  "artist":     "Panic! At The Disco", // required, primary artist only
  "durationMs": 178000,                // required
  "playedAt":   1755800000000,         // required, ms, when the play STARTED
  "album":      "Death of a Bachelor", // optional
  "artwork":    "https://…/500x500bb.jpg", // optional
  "timeEstimated": true                // optional: Recover worked the time out
}
```

```jsonc
{ "success": true, "inserted": true }
```

`inserted` should be `false` when you recognized the play as a duplicate and
did not store it again. stylo shows that as **deduped** rather than an error,
so returning it honestly keeps the log accurate.

**Deduplicate on the server.** stylo retries failed scrobbles, and the Recover
flow can resubmit an older play. Matching on `(name, artist, playedAt)` within
a minute or so is enough.

`timeEstimated` marks a play stylo found after the fact, whose time is its best
guess. Remember it: only plays marked this way may be removed again. When the
real play arrives as a duplicate of an estimate, drop the mark.

---

## `POST /api/scrobble/batch`

Many plays in one request, for sending imported history. stylo sends 200 at a
time. Each play is shaped as above.

```jsonc
{ "plays": [ { "name": "…", "artist": "…", "durationMs": 178000, "playedAt": 1755800000000 } ] }
```

```jsonc
{ "success": true, "inserted": 187 }   // how many you did not have
```

Store all of them or none. stylo marks every play in the request as sent, so
one that was quietly left out would never be sent again. On a server without
this endpoint (`404` or `405`) stylo sends them one at a time.

---

## `PATCH /api/scrobble/time`

Gives a play sent at an estimated time its real one.

```jsonc
{ "name": "Victorious", "artist": "Panic! At The Disco",
  "from": 1755800000000, "to": 1755796400000, "durationMs": 178000 }
```

```jsonc
{ "success": true, "updated": 1, "removed": 0 }
```

`from` matches exactly. If the real play is already stored near `to`, remove
the estimate instead and answer `"removed": 1`. With both at `0`, stylo sends
the play as a new one.

---

## `DELETE /api/scrobble`

Takes back an estimate that turned out not to be a play.

```jsonc
{ "name": "Victorious", "artist": "Panic! At The Disco", "playedAt": 1755800000000 }
```

```jsonc
{ "success": true, "removed": 1 }
```

Only ever remove a play marked `timeEstimated`. For any other answer
`"removed": 0`.

---

## `GET /api/apple-music/history?limit=0`

Doubles as the connection test and the lifetime stats source. `limit=0` means
"no rows, just the totals".

```jsonc
{
  "totalTracks":     1968,
  "uniqueTracks":    1356,
  "uniqueArtists":    757,
  "totalMinutes":    5921,
  "firstScrobbleAt": 1737700000000,   // nullable
  "topArtists": [ { "name": "Taylor Swift", "plays": 111 } ],
  "topTracks":  [ { "name": "FADE", "artist": "Alesso & Pendulum", "plays": 18 } ]
}
```

`topArtist` and `topTrack` (singular) are accepted as legacy single-item
alternatives to the arrays.

These totals are what the app's Stats screen and Achievements page count from,
so they should be lifetime figures — not a recent window. The phone only keeps
its last 500 plays, so anything beyond that exists only here.

---

## `GET /api/apple-music/track-history?title=…&artist=…`

Every time you have played one track. Both parameters are URL-encoded.

```jsonc
{ "plays": [ { "playedAt": 1755800000000 } ] }
```

Return `{"plays": []}` for a track you have never played — an empty list is a
real answer and stylo renders it as "no plays yet".

**Match the artist the way it was written.** stylo strips featured credits
before sending, so it asks about `Slayyyter`, never
`Slayyyter feat. Ayesha Erotica`. If you store the full credit, normalize on
your side too or every featured track will look unplayed.

---

## `GET /api/apple-music/artist-history?artist=…`

```jsonc
{
  "totalPlays":    46,
  "firstPlayedAt": 1737700000000,      // nullable
  "tracks": [
    { "title": "Lover", "plays": 12,
      "firstPlayedAt": 1737700000000, "lastPlayedAt": 1755800000000 }
  ]
}
```

An artist you have never played should be a `404` or an empty `tracks` array —
stylo treats an empty list as "no data" and falls back to local numbers rather
than showing an authoritative-looking zero.

---

## `PATCH /api/scrobble/artwork`

Backfills cover art for a play that arrived without one, which happens when
artwork had not resolved by the time the track ended.

```jsonc
{ "playedAt": 1755800000000, "artworkURL": "https://…/500x500bb.jpg" }
```

Match on `playedAt` and update in place.

---

## `POST /api/now-playing`

Fire-and-forget. What is playing right now, for the live strip on the page.

```jsonc
{
  "name":     "Victorious",
  "artist":   "Panic! At The Disco",
  "album":    "Death of a Bachelor",  // nullable
  "artwork":  "https://…"             // nullable
}
```

When playback pauses or stops, stylo sends `{ "clear": true }` and the strip
disappears. A signal that is never cleared (a phone that lost its connection)
is dropped after twelve minutes.

These are not written to history. A now-playing ping is not a play, and the
same track arrives again through `/api/scrobble` if it finishes.

---

## `GET /api/account`

Public. Whose server this is, which stylo shows once connected.

```jsonc
{ "name": "Sam", "avatarInitials": "S" }
```

Answers `404` until the page has been given a name on the setup screen or
through `SITE_NAME`.

---

## `POST /api/live-activity` and `POST /api/live-activity/end`

Only needed if you want stylo's Lock Screen Live Activity to keep updating
while the app is suspended, which requires forwarding APNs pushes. Skip both
unless you are set up for push. The app degrades to updating the activity
itself while it is awake.

---

## Checking it works

With your deploy live and your secret exported:

```bash
export STYLO_URL=https://your-domain.com
export STYLO_SECRET=your-key

# 1. Connection test — this is what stylo's Save button calls.
curl -s -H "Authorization: Bearer $STYLO_SECRET" \
  "$STYLO_URL/api/apple-music/history?limit=0" | jq

# 2. The write path. This is the one that has to work.
curl -s -X POST -H "Authorization: Bearer $STYLO_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","artist":"Test","durationMs":180000,"playedAt":'"$(date +%s)"'000}' \
  "$STYLO_URL/api/scrobble" | jq

# 3. Send it twice. The second should come back inserted:false, not an error.
```

Step 2 should return `{"success":true,"inserted":true}`, and running it a
second time `inserted:false` — that is the dedupe working, not a failure.

A 401 means the key does not match, or the server has none yet because
`/setup` has never been opened; the response body says which.

Send the write requests without a key too. Every one of them should refuse you.

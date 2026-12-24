# Recently Played

> A music page of your own, at your own address, that fills itself in as you
> listen.

This is the listening page from [clowe.dev/music](https://clowe.dev/music),
packaged so anyone can have one. The [stylo](https://github.com/clowe199/CloweScrobbler)
iOS app watches Apple Music on your iPhone and sends each play here. This
project receives them, keeps them, and draws the page.

## Set it up

Two steps. There is nothing to configure and no key to invent.

**1. Deploy it.** Pick one:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fclowe199%2Frecently-played-mockup&project-name=recently-played&repository-name=recently-played&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%5D)
&nbsp;
[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/new/template?template=https%3A%2F%2Fgithub.com%2Fclowe199%2Frecently-played-mockup&referralCode=PoO3nM)

**2. Open your new address and tap Connect stylo.** A fresh deploy opens on a
setup screen. On the iPhone that has stylo, tap the button. On a computer,
point the iPhone camera at the QR code. stylo opens, asks you to confirm, and
is connected.

That's it. Finish a song and it is on your page at `your-address/music`.

### What each host needs

Plays have to be kept somewhere that outlives a restart. Each host does that
differently, and the setup screen tells you in plain words if it is missing.

| Host | Where plays are kept | What you do |
| --- | --- | --- |
| **Vercel** | A Neon Postgres database | Nothing. The deploy button creates it and connects it. |
| **Railway** | A volume mounted at `/data` | Attach one to the service if the template did not. |
| **Docker** | A volume mounted at `/data` | `-v recently-played-data:/data` |
| **A VPS or a Pi** | The `data/` folder next to the code | Nothing. |

Full walkthroughs are in [docs/deploy.md](docs/deploy.md).

### How the key works

stylo and your server share a key so that only your phone can write to your
history. The server makes that key itself the first time its setup screen is
opened, and gives it to stylo through the Connect link. Once stylo has
connected, the setup screen never shows the key again.

So connect before you share the address. If you would rather bring your own
key, set `CRON_SECRET` and the server uses that instead and never displays it.

## Try it without deploying

```bash
git clone https://github.com/clowe199/recently-played-mockup
cd recently-played-mockup && npm install && npm run dev
```

Open <http://localhost:3000>. With no plays yet, the page shows a few sample
songs so you can see what it looks like.

## What you're getting

A single animated page at `/music`:

- A **3D CoverFlow** album carousel with keyboard, touch and click controls
- A **stats strip**: total plays, unique tracks, time listened
- A **now-playing strip** that appears while something is playing
- A **detail panel** per album with the track list, replay counts and
  30-second previews from the public iTunes Search API
- **Ambient color** behind everything, taken from the selected album's art

Behind it, the endpoints stylo talks to: receiving plays, de-duplicating
retries, taking years of imported history in one go, correcting a play's time,
backfilling artwork, now-playing, and the lifetime history the app's
Stats and Track Details screens read back. See [docs/stylo-api.md](docs/stylo-api.md).

Next.js 15, TypeScript, Tailwind and Framer Motion. MIT licensed.

## Make it yours

No code edits needed for the basics:

| What | How |
| --- | --- |
| Your name, and the initial in the corner | Type it on the setup screen, or set `SITE_NAME` |
| The accent color | Set `ACCENT_COLOR` to a hex value like `#1db954` |
| A "home" link back to your own site | Set `HOME_URL` |

Everything beyond that is in [docs/customize.md](docs/customize.md).

## Guides

| Guide | What it covers |
| --- | --- |
| [**Getting started**](docs/getting-started.md) | Running it locally and what is running |
| [**Deploy**](docs/deploy.md) | Vercel, Railway, Docker and bare-metal Node |
| [**stylo API**](docs/stylo-api.md) | Every endpoint the app calls, with examples |
| [**Other data sources**](docs/data-sources.md) | Where plays are kept, and feeding the page from Last.fm or a Spotify export instead |
| [**Customize**](docs/customize.md) | Colors, fonts and copy |
| [**Architecture**](docs/architecture.md) | How the page is built and why it animates the way it does |

## License

MIT. Do whatever you want. A mention back is appreciated but not required.

## Credits

Design and original implementation: [clowe](https://clowe.dev).
Album previews: the [iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/).

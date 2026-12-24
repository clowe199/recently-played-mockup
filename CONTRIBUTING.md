# Contributing

This is a small project. Contributions welcome but not expected.

## What's in scope

- **Bug fixes** to the page itself.
- **More storage backends** in `src/lib/store/`, and **more data-source
  recipes** in [`docs/data-sources.md`](docs/data-sources.md).
  If you wired this up to YouTube Music, Tidal, Plex, Subsonic, or something
  else exotic, a PR adding the recipe is great.
- **Better documentation**. If you got stuck somewhere, that's evidence the
  docs failed — a PR fixing the part that tripped you up helps the next
  person.
- **Accessibility improvements**. Keyboard nav, screen reader labels,
  reduced-motion handling.

## What's out of scope

- **New features that bloat the page.** This is meant to be a starting
  point, not a Swiss army knife. If you're adding a tab system or a search
  bar, that's a fork, not a PR.
- **Build-system changes** (alternate bundlers, monorepo splits, etc.) —
  the deliberate simplicity is the point.
- **Accounts or multi-user hosting.** One deploy is one person's page. That
  is what keeps setup to two steps.

## How

1. Fork.
2. Branch off `main`.
3. Make the change.
4. Run `npm run typecheck && npm run build && npm test`. The tests start the
   built server and talk to it the way stylo does, once with plays in a folder
   and once in Postgres. They bring their own database.
   GitHub runs the same checks, and builds the Docker image, on every PR.
5. Open a PR with a one-paragraph description of what changed and why.

That's it.

## A note on style

The single-file `MusicPage.tsx` is intentional. Don't split it up.

The Tailwind classes are intentionally long and inline. Don't extract them
into `@apply` blocks or styled components.

The comments throughout the codebase favor explaining *why* over *what*.
Match that pattern.

## Reporting bugs

Open an issue with:

- A short description of what you expected vs what happened.
- Browser + OS, if it's a rendering issue.
- A link to a reproduction if you can — even a CodeSandbox of a reduced
  case helps.

For sensitive bug reports (e.g. an XSS in a recipe), email instead of filing
an issue.

---

That's the whole contributing guide. Be excellent.

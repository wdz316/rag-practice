# Gamer Identity — Player Poster

A runnable player-identity site generated from **public Steam records**: a GI
portal landing page, then a poster with an explainable identity title, two or
three game arcs, the games that carry them, a recently-played list and a
downloadable share card.

Four routes, native copy in each language:

- English: `/` (portal), `/player` (full profile)
- Chinese: `/zh` (portal), `/zh/player` (full profile)
- Add `?player=live` to either route to read the gitignored live import.

> This replaces the earlier six-dimension "behavioural profile". There are no
> personality scores, no 0–100 bars and no radar chart. An arc is a theme of
> recorded play — hours, tags and specific games — not a trait or an ability.

---

## Quick start

```bash
cd gamer-identity
npm install
npm run dev                 # http://localhost:3210

npm run build && npm start  # production build on :3210
npm run verify              # 66 rule checks, no build step
npm run acceptance          # 145 browser checks against a running server
npm run screenshots         # docs/screenshots (needs the server)
npm run screenshots:live    # real account -> gitignored docs/live-screenshots
```

Requires Node 20+. No database, no account, no API key, no deployment.

---

## What the page claims — and what it refuses to claim

| Shown | Source |
| --- | --- |
| Nickname, avatar | Public Steam profile (keyless XML / API) |
| Owned games, playtime, last played | Steam library import (see below) |
| Steam tags per game | Public store page |
| Game arcs, identity title, shares | **Rule-computed** from the two items above |
| Achievements | Only when the source provides counts; titles need the Web API |

Not shown, because public records cannot support them: a personality type, a
social-skill rating, a psychological score, a global rank or percentile.

Two lines in the domain encode this:

- `src/domain/arcs.js` — tag weights, attribution rules, title table.
- `src/domain/signature.js` — page-level assembly (arcs, identity, games, gaps).

Every sentence in the UI is theme copy; a locale can change wording but never an
arc id, an hour, a share or a title id.

---

## How a game arc is computed

1. Each public game with recorded time is scored against five arcs through its
   Steam tags. For a single arc, the **strongest matching tag wins**, so a long
   tag list cannot stack up.
2. The game's hours go to the arc(s) with the highest weight. An exact tie is
   **split evenly**; the page says so where it happens.
3. Hours are never counted in two arcs at once. Arc hours therefore add up to at
   most the analysed playtime, and anything without a mapped tag is reported as
   **unclassified** instead of being spread around.
4. An arc is displayed only if it has **≥ 10 hours and ≥ 4%** of analysed time.
   The top three are shown; the rest stay in the deep archive.

Arc names (English / 中文): Competitive Arenas / 竞技战场, Systems & Command /
系统与统御, Worlds & Discovery / 世界漫游, Stories & Characters / 故事与角色,
Co-op & Shared Play / 协作与同场.

**Co-op hours are not social skill.** The arc measures time in games built for
playing together. The Chinese description says the same thing, and the gate
fails if that negation disappears.

### Identity title

The title comes from a lookup table over the two strongest arcs
(`PAIR_TITLES`), with single-arc fallbacks. If the top two arcs are within
**2 percentage points**, the title is `CROSS_GENRE` / 跨界玩家, paired with the
specific arcs — never a vague "broad" label and never a score.

Examples from the rules, not from a player: Arenas + Systems → *Tactical
Commander / 战术统御者*; Systems + Worlds → *Stellar Tactician / 星海战术家*.

### Current real account (local, gitignored)

The local import currently reads: **2,975 h analysed, 32 games**, and produces:

| Arc | Hours | Share |
| --- | --- | --- |
| Competitive Arenas / 竞技战场 | 1,030 | 35% |
| Systems & Command / 系统与统御 | 963 | 32% |
| Worlds & Discovery / 世界漫游 | 575 | 19% |

Identity: **Tactical Commander / 战术统御者**. Representative games: the
Overwatch library, PUBG, EVE Online, Tower Dominion. The numbers are printed by
the page; the gate re-computes them from the same file.

---

## Page structure

### Portal (`/`, `/zh`)

Nav, hero with the player's own card (and the page's single entry pill under
it), then three panels. The panels
are: most-played games with last-played dates; dated achievement unlocks per
year (the only real time series the public profile exposes); and the recorded
hours split across arcs as a glowing ring. The split replaces the reference's invented "global
player distribution", and the chart replaces a per-year playtime series Steam
does not provide. Below the panels, five clickable hotspots on the hero planet
switch a demo-only regional heat panel (`src/data/demo-global.js`, amber
"Demo data" tag — never on the profile pages, never mixed into real figures).
The hotspots are positioned by the same orthographic projection the globe
shader uses (centre-facing test `z > 0` in `src/components/home/GlobalHeat.tsx`),
so a dot is only rendered while its region faces the viewer, and always sits
on that region's landmass. Clicking a hotspot (or pressing Enter on it) rotates
the globe to that region; dragging rotates freely and releases into a slow
spin.

The hero planet is a true 3D orthographic globe (hand-written WebGL fragment
shader over `<canvas>`, no three.js) textured with **NASA Earth Observatory,
Black Marble** (Suomi NPP VIIRS 2016 city-lights composite, 1km), obtained as
the Wikimedia Commons mirror
([File:BlackMarble20161km.jpg](https://commons.wikimedia.org/wiki/File:BlackMarble20161km.jpg))
of the NASA original — **public domain (PD-USGov)**: a work of the US federal
government, created solely by NASA, not protected by copyright.
`public/earth-night-equirect.webp` is that equirectangular image resized to
3600×1800 (~249KB, webp) for the shader. The NASA Earth Observatory direct
download timed out from the build environment, hence the Commons mirror of
the same NASA file; the footer credit names the source. When WebGL is
unavailable the globe falls back to the older static Americas disc
(`public/earth-night-americas.webp`, likewise NASA Black Marble, public
domain) plus a labelled chip row, so every region stays reachable.

First-screen contract (1440×900 and 1280×800): the title is one line, the
disc top stays below the nav strip (which carries a dark gradient scrim),
and all three panel heads are inside the first screen.

### Profile (`/player`, `/zh/player`)

1. **Poster** — avatar, nickname, identity title, one data-backed line, 2–3
   records, the four most-played covers. On phones the strongest arc and a share
   button follow immediately.
2. **My game arcs** — two or three arcs with hours, share, description, top
   games and the exact tag that supports them.
3. **These games made the page** — the four most-played games, each labelled
   with the arc(s) its own tags feed.
4. **Recently entered worlds** — dated activity, or an honest empty state.
5. **Deep archive** (collapsed) — full composition incl. unclassified hours,
   records, known gaps and every analysed game.

No radar, no score bars, no numbered micro-labels in the hero.

---

## Sharing

- The hero and the sticky phone bar open a share dialog.
- Primary action: `navigator.share`. When file sharing is available it sends the
  PNG; otherwise it shares the link. If the browser has no Web Share at all, it
  copies the link and reports the result.
- **Download card** is a plain link to `/api/card/<size>?player=…&lang=…`, so it
  works without JS: `1200×630` (link previews), `1080×1080` (posts),
  `1080×1920` (stories).
- Cards are rendered server-side with Skia (`@napi-rs/canvas`) and the system CJK
  font, from the same signature the page shows. They contain nickname, title,
  arc shares, representative covers and the import date — **no SteamID, no
  friends, no country**.
- Open Graph + Twitter tags are generated per page from the same data. When the
  public signal is too thin for an identity title, **no preview image is
  advertised** and the card route returns `409`.
- Live pages send `robots: noindex`; link unfurlers still read the OG tags.
- Set `GI_SITE_URL` (e.g. `https://example.com`) so `og:image` is absolute in
  production. The default is `http://127.0.0.1:3210`.

---

## Locales

Language is a route (`/` + `/player` and `/zh` + `/zh/player`), not a query
parameter, so each route can send its own `<html lang>`. The switch keeps
`?player=` and stays on the same kind of page.

- English copy lives in `src/themes/cyber-neon/theme.js`; Chinese in
  `src/themes/cyber-neon/locales/zh.js`.
- The gate requires identical key sets, identical `{placeholder}` sets, no
  untranslated long strings, translated arc/title names, and no change to an
  arc, title or hour between locales.
- Numbers and dates format per locale: `2,975` / `2,975 小时`,
  `27 Nov 2025` / `2025年11月27日`.
- Steam tags stay in Steam's English keys (`online-co-op`, `soulslike`): they are
  store metadata about a game, not interface copy.

---

## Importing a real Steam profile

```bash
# 1. Profile URL, id or vanity; no API key:
node scripts/steam-live.mjs https://steamcommunity.com/id/gaben
node scripts/steam-live.mjs 76561197960287930

# 2. Library: a Web API key (achievement titles included)...
$env:STEAM_API_KEY="…"; node scripts/steam-live.mjs <profile> --achievements

# ...or a browser export of the owner's own library page (no key):
node scripts/steam-live.mjs --raw src/data/steam-live.raw.json
```

`?xml=1` resolves the profile and reports `privacyState` without a key. The
importer **refuses anything that is not `public`**:

```text
$ node scripts/steam-live.mjs https://steamcommunity.com/profiles/<id>/
profile   : … (…) — friendsonly
✗ Profile is not public (privacyState = friendsonly).
  Friends-only libraries are refused on purpose: friend visibility is not
  permission to build a profile page.
```

A public URL proves the profile exists; the library also needs **Game details =
Public** (or the owner's consent) before it can be imported. Output goes to
`src/data/steam-live.local.json`, which is **gitignored** together with
`src/data/steam-live.raw.json` and `docs/live-screenshots/`.

---

## Fixtures

| Fixture | What it tests |
| --- | --- |
| `flagship` (default) | full identity, 3 arcs, achievements, covers |
| `mixed` | CJK/Japanese titles, long title, missing cover, unclassified game |
| `sparse` | 6 hours, 2 games → no arc, no title, no card |
| `private` | private library → no games, no title, no card, gaps listed |

`?player=live` reads the gitignored local import. If it is missing, the page
falls back to the default fixture and keeps the MOCK label.

---

## Verification

`node verify/run.cjs` — **66 checks**:

1. Arc attribution adds up, no double counting, exact ties split.
2. Identity titles come from the pair/single table; near-ties become
   `CROSS_GENRE`; low data gets no title.
3. No personality/ability/ranking wording, no scores or percentile fields.
4. Mock labelling, real Steam CDN covers, gitignored personal data.
5. Stats and records agree with the games.
6. Locale parity, placeholder parity, translated arcs/titles, no locale drift.
7. Share cards: three sizes, no private identifiers, route validation,
   clipboard fallback, no fake success, OG/Twitter metadata.
8. Steam URL parsing and the non-public refusal.

`node scripts/acceptance.cjs` — **145 browser checks** against a running server:
six routes (live/master/private/sparse/mixed, EN/中文), `<html lang>`, OG/Twitter
tags, highlight image present/absent, share dialog, preview load, clipboard
fallback, card dimensions and the `409`/`400` paths.

Additional gates: `npx tsc --noEmit --incremental false`, `npm run build`.

---

## Known limits

- **Achievement titles** need the Web API; a browser export only has counts. The
  page says "titles were not exported" rather than claiming none exist.
- **Two-week playtime** is absent from browser exports; recent rows omit it.
- **Steam level** is not in the XML/browser path; it is listed as a known gap.
- **Arc coverage** depends on the tag vocabulary in `src/domain/arcs.js`.
  Unmapped tags stay unclassified and the archive reports the split.
- **No global statistics.** No percentile, no rank, no "better than X%".
- **Card rendering** needs a CJK font on the host (Noto Sans SC / Microsoft YaHei
  / PingFang SC / Source Han). On a host without one, Chinese card text would
  fall back to a Latin face; the page itself is unaffected.
- **Not deployed.** `GI_SITE_URL` must be set for absolute OG image URLs.

Screenshots: `docs/screenshots/` (mock, incl. `zh-*`), and
`docs/live-screenshots/` (real account, gitignored).

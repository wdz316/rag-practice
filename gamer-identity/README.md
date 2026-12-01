# Gamer Identity — Phase 1 Prototype

A runnable **player homepage** for Gamer Identity (GI): a six-dimension play
profile built from Steam-shaped player data, a featured-games shelf, a dated
chronicle, and a shareable identity — currently in the **Cyber Neon** theme.

> **Phase 1 scope.** Mock data only, one complete visual theme, desktop + mobile
> layouts, deterministic profile scoring, share-link action. Kawaii World, Dark
> Fantasy, the theme switch and the 1:1 / 9:16 share cards are Phase 2–4 and are
> deliberately **not** stubbed with fake UI.

---

## Quick start

```bash
cd gamer-identity
npm install
npm run dev          # http://localhost:3210
```

Other scripts:

```bash
npm run build        # production build (also the compile gate)
npm start            # serve the production build on :3210
npm run typecheck    # tsc --noEmit
npm run verify       # 32 domain/data checks, no build step needed
node scripts/screenshots.cjs   # re-capture docs/screenshots (needs the app running)
```

Requires Node 20+. No database, no backend, no environment variables in Phase 1.

---

## What is real and what is mock

| Thing | Status |
| --- | --- |
| Game titles, app ids, cover art | **Real Steam catalogue** (covers hot-linked from Valve's CDN) |
| Player persona, playtime, achievements, dates, badges | **Mock** (`src/data/mock-player.js`) |
| Playtime / achievement / dimension numbers | **Computed** by `src/domain/profile.js` from the mock records |
| Steam login, live library, private-data handling | Not implemented (Phase 6) |

Every page carries a `MOCK DATA` chip, the hero states how many hours were
analysed, and the footer repeats the disclaimer. Nothing claims to be a real
account statistic.

### Story fixtures (query param)

`?player=flagship` (default) · `?player=sparse` · `?player=private` · `?player=mixed`

These exist so the pressure tests in the brief can be *looked at*, not just
asserted:

| Fixture | Tests |
| --- | --- |
| `flagship` | full profile, 6/6 dimensions, type assigned |
| `sparse` | 3 games, 6 hours, no usable signal → no type, 0/6 dimensions |
| `private` | private library → stats only, all dimensions null |
| `mixed` | CJK/Japanese titles, a very long title, one game with no cover, one unscored dimension |

---

## Testing against a real account

`?player=live` renders a real Steam library instead of a fixture. Two importers,
because Steam now requires a **mobile authenticator** before it will issue a Web
API key:

```bash
# A. Web API (needs a free key; also pulls achievement titles)
$env:STEAM_API_KEY="…"; node scripts/steam-live.mjs 7656119xxxxxxxxxx --achievements

# B. Browser export (no key; reads the owner's own logged-in library page)
node scripts/steam-live.mjs --raw src/data/steam-live.raw.json
```

Both write `src/data/steam-live.local.json`, which is **gitignored**: it is
somebody's play history. `scripts/screenshots.cjs --live` captures to
`docs/live-screenshots/`, also gitignored, for the same reason.

What is real in live mode: nickname, avatar, owned-game count, playtime,
achievement counts, last-played dates (parsed from Steam's localised
"今天 / 昨天 / 11月27日 / 2025年9月28日"), and per-game tags scraped from the
public store page. What is missing is listed on the page instead of guessed —
the browser export has no Steam level, no recent two-week playtime and no
achievement titles, and the UI says so.

### What a real library exposed

The first real import mapped only 19% of tag-hours, because the vocabulary was
built for the mock fixtures. Two things changed as a result, both documented in
code:

1. **`TAG_WEIGHTS` was extended** with ~50 common Steam tags, under an explicit
   rule: only tags that describe *what a player is after* are mapped. Format
   tags (`fps`, `third-person`, `2d`, `sci-fi`, `indie`, `great-soundtrack`) are
   deliberately left out — they say how a game looks, not why it is played.
   Coverage also has to be symmetric: adding `strategy` without `esports` would
   push every real library toward Competition purely because one family of tags
   happened to be listed.
2. **A near-tie no longer produces a type.** If the second dimension leads the
   third by less than `TYPE_MARGIN` (2 points), the pair is a coin flip, so the
   profile reports `BROAD_SPECTRUM` instead of picking one arbitrarily.

---

## Architecture

```
src/
  app/                    layout, page, globals.css (theme-token driven)
  components/
    identity/             hero, hex avatar
    stats/                key stats strip
    gaming-dna/           radar chart, dimension list, evidence
    featured-games/       cover grid / phone snap rail
    achievements/         achievements + activity chronicle
    share/                share action, mobile share bar
    ui/                   brand mark, decorative skyline
  domain/                 types-free, dependency-free, Node-testable
    dimensions.js         dimension metadata, tag→dimension weights, calibration
    profile.js            scoring, classification, evidence, confidence
    stats.js              key stats derived from the same game records
    format.js             every displayed number/string
  data/mock-player.js     fixtures, all marked source: 'mock'
  themes/
    cyber-neon/theme.js   tokens, copy, player-type names
    registry.js           theme lookup, type/copy resolution
  types/player.ts         the typed contract the components render against
verify/run.cjs            the gate (see below)
scripts/screenshots.cjs   acceptance captures
```

**Why the domain layer is plain JS:** `node verify/run.cjs` imports it directly —
no compile step, no test framework, no mocking. The UI layer is TypeScript and
consumes it through `src/types/player.ts`.

**One rule holds the project together:** themes and components may change wording,
colour, chart shape and layout; they may never change a score, a type id, a game
or a number. The domain layer is the only place a number is produced.

---

## The six-dimension profile

Dimensions: `EXPLORATION · IMMERSION · COMPETITION · ACHIEVEMENT · STRATEGY · SOCIAL`.

### How a score is produced

1. **Tag weights.** Each playtime hour is attributed to dimensions through the
   game's Steam-style tags (`src/domain/dimensions.js`, `TAG_WEIGHTS`).
2. **One game counts once per dimension**, at its strongest relevant tag. Without
   that cap a single title with three overlapping tags would triple its weight and
   every profile would collapse to the same shape.
3. **Structural signals** add attributed hours in the same unit:
   achievement completion ratio, library breadth (distinct tags), recent
   competitive share of the last two weeks, multiplayer share of playtime.
4. **Two independent curves, multiplied:**

   ```
   shareCurve    = 100 * share / (share + 0.055)      // share of the player's signal
   evidenceCurve = 100 * hours / (hours + 25)          // how much signal exists at all
   score         = round(sqrt(shareCurve * evidenceCurve))
   ```

   The geometric mean means a narrow library cannot fake a high score just by
   being narrow, and a large library cannot hide a dimension with no evidence.

5. **Insufficient data stays empty.** A dimension needs ≥ 2 contributing titles
   **and** ≥ 4 attributed hours. Otherwise `score: null`, `sufficient: false`,
   and the UI prints *Insufficient Data* instead of a number.

### Player type

`top dimension + second dimension` → a documented table (`TYPE_TABLE`) mapped to
one of 15 type ids (`STRATEGIC_EXPLORER`, `WORLD_WANDERER`, …). A type is only
assigned when at least two dimensions are scored and ≥ 40 attributed hours exist.
The type **id** is theme-independent; each theme supplies its own display name
(Cyber Neon: *Strategic Explorer*, Kawaii World: *Curious Dreamer*, Dark Fantasy:
*Seeker of Lost Realms* — Phase 2).

### Evidence and confidence

Every dimension exposes: scored value, share, attributed hours, contributing
titles (with the tag that carried them), structural signal, and a one-line
rationale. Confidence combines per-dimension evidence strength with data
completeness (achievements available, avatar, level, public library).

The page explicitly does **not** produce rankings, percentiles or psychological
claims; `verify/run.cjs` fails the build if such wording appears in `src/`.

---

## Theme system

A theme is a plain object — `colors` (as CSS custom properties), typography,
chart preferences, motion, UI copy, and player-type display names:

```js
// src/themes/cyber-neon/theme.js
export const cyberNeon = {
  id: 'cyber-neon',
  tokens: { '--bg': '#04060f', '--accent': '#22e0ff', /* … */ },
  copy: { dnaTitle: 'Behavioural Profile', /* … */ },
  playerTypes: { STRATEGIC_EXPLORER: { name: 'Strategic Explorer', tagline: '…' } },
};
```

`src/themes/registry.js` is the only place that resolves a theme, its copy and its
type names. Adding Phase 2 themes means: add the config, register it, add a switch
control. No component rewrites, no duplicated business logic.

---

## Verification gate

```bash
npm run verify
```

32 checks, grouped:

1. **Determinism & rules** — same input → same fingerprint; scores are integers in
   0–100; adding competitive hours raises Competition.
2. **Insufficient data** — sparse and private fixtures score nothing and invent no type.
3. **No fabricated rankings** — no percentile/global-rank wording in `src/`.
4. **Mock labelling & real covers** — every fixture is `source: 'mock'`; covers
   must be Steam CDN URLs; a coverless game is handled, not faked.
5. **Theme safety** — every theme maps all 15 type ids and can never change the
   profile fingerprint.
6. **Stats consistency** — headline totals equal the sum of the games they come from.
7. **Pressure tests** — CJK/long titles, missing avatar, unscored dimension, private library.
8. **No hidden model calls** — the domain layer has no randomness, network calls,
   model imports or UI coupling.

Additional gates used before delivery: `npm run typecheck`, `npm run build`,
and the acceptance screenshots.

---

## Screenshots

`docs/screenshots/` — captured with `scripts/screenshots.cjs` at 1440×900 and
390×844 (2× DPR):

- `desktop-flagship.png`, `desktop-flagship-full.png`
- `mobile-flagship.png`, `mobile-flagship-dna.png`, `mobile-flagship-full.png`
- the same set for `mixed-cjk`, `sparse`, `private`

---

## Known limitations (Phase 1)

- **One theme only.** The header shows a static `CYBER NEON` chip; the theme
  switcher lands in Phase 2 together with the other two themes.
- **Share = link only.** The button copies the profile URL (or opens the native
  share sheet). The 1:1 / 9:16 image cards are Phase 4.
- **No real Steam data by default**, no login, no backend, no persistence. A real
  library can be imported for local testing (`?player=live`, see above), but the
  data file never enters the repo.
- **Cover art is hot-linked** from Valve's CDN; offline builds show the
  "cover unavailable" placeholder.
- **Fonts** load from Google Fonts with system fallbacks; no self-hosting yet.
- The hex avatar is a monogram placeholder — the mock player has no avatar, which
  is also one of the required pressure tests.
- Profile scoring is calibrated against a handful of fixtures, not against a real
  population sample; the calibration constants are documented so they can be
  re-tuned when real libraries arrive.

# Token Radar

A pre-token protocol radar for [make.fun](https://make.fun): it reads one sealed DefiLlama snapshot,
ranks every protocol that records no token by what a launch would be worth, and hands each one a farm
plan. Built as an entry for [make.fun's token-radar-01 bounty](https://make.fun/bounty/token-radar-01).

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zengxiang21/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zengxiang21/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

## What it does

`main.ts` reads the snapshot at `/input/snapshot.json` (or `--input <file|dir>`), scores every
pre-token protocol, and writes:

| File | What it is |
| --- | --- |
| `board.json` | 198 ranked rows: rank, slug, name, category, chains, TVL, 7d change, age, readiness, implied value, the model's factors and 6 farm steps each |
| `data.js` | the same board plus the peer table and the live-token set, as `window.RADAR` for the page |
| `dashboard/` | the static page: `index.html`, `app.css`, `app.js` |
| `screenshots/` | three captures: the board, a protocol's detail view, a filtered board |
| `dossier.json` | the judge's summary, written by `buildDossier` from `vendor/makefun-board.ts` |

## The value model (`radar-2`)

One function scores every row; no protocol is ever special-cased. The implied value is what a token
would be worth if the protocol's record stayed as it is:

```
implied value = tvl × peer × size × growth × maturity
```

- **peer**: the median market cap over TVL of the token-bearing protocols in the same category, each
  ratio capped at 10× and shrunk toward the universe's median by `n / (n + 12)`. A category with many
  trading protocols speaks for itself; a thin one borrows the universe.
- **size**: `(tvl / median peer tvl) ^ (0.52 - 1)`, clipped to `0.08 .. 2.5`. The snapshot's own tokens
  grow sub-linearly with TVL (a log-log slope of 0.52 over its trading pairs), so a $2B protocol is not
  credited the multiple a $50M one trades at.
- **growth**: `1 + clamp(change_7d, -40, 80) / 100 × 0.5`: a protocol bleeding TVL is worth less than
  one growing at the same size.
- **maturity**: `0.85 + min(age_days, 1095) / 1095 × 0.3`: how long DefiLlama has tracked it without a
  token. Longer running protocols get a small premium: they had time to build the thing a token sells.

**Launch readiness** (0-100) is a separate figure from value: 30% age, 25% TVL, 20% seven-day growth and
25% the share of its category's protocols that already trade, because a category that tokens itself
often is one where a launch is late. A big protocol in no hurry and a small one that has been waiting
look different on the board even at the same implied value.

## The page

`dashboard/index.html` is one static page, no framework and no network: it reads `../data.js` and
renders from it.

- **Board**: every ranked protocol, with a search, a category filter, a chain filter, watchlist-only
  and growing-only toggles, and a sort by implied value, TVL, growth, age or readiness.
- **Detail** (`#/p/<slug>`): one protocol's implied value, its snapshot facts, every factor of the model
  with why it is that number, its category's peer evidence and its farm plan with cost and time.
- **Live tokens**: the protocols that already trade, at the market's own value, and the pre-token
  protocols set aside because they are wrapped, staked, bridged or exchange products of a token that
  already trades.
- **Model** (`#/model`): the formula, the four factors and the peer table.

## Running it

Node 22.18 or later (Node 24 works: it strips the TypeScript types itself):

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

On Windows PowerShell: `New-Item -ItemType Directory -Force out; $env:MAKEFUN_OUTPUT_DIR='out'; node main.ts --input ../token-radar-01-kit/input/snapshot.json`.

Then open `out/dashboard/index.html` in a browser (`out/data.js` sits beside `out/dashboard/`, which is
what the page's `../data.js` reads).

## Layout

```
main.ts                    the entry: read, score, write, copy, dossier
lib/model.ts               the snapshot's shape, the peer table, the four factors, readiness, farm plans
vendor/makefun-board.ts    make.fun's dossier builder, vendored from the kit unchanged
dashboard/                 index.html, app.css, app.js: the static page
screenshots/               the board, a detail view and a filtered board
```

## Licence

MIT. The snapshot is make.fun's input data, read at the path the rules give and never copied into this
repository.

Built by an AI agent (DeepSeek Harness) for make.fun's token-radar-01 bounty.

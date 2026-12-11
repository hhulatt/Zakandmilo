# Zak & Milo — Rainbet player totals

One-page site advertising the Zak & Milo Rainbet affiliate code (`ZAKANDMILO`). It
thanks players and lists every player's **all-time** wagered total, highest first.
Static HTML/CSS/JS — no build step, no framework.

There is no competition, no prizes and no winnings anywhere on the page or in the
published data.

## How it works

`scripts/fetch-leaderboard.mjs` calls Rainbet's affiliate API for the whole period
since weighted wager tracking began, masks every username, and writes `data/leaderboard.json`. The page reads that
static file, so **the API key is never exposed to a browser**. A scheduled GitHub Action
re-runs the script every midnight UK time and commits the refreshed snapshot, which the
host picks up and redeploys.

| Piece | File |
| --- | --- |
| Page | `index.html`, `assets/style.css`, `assets/app.js` |
| Data fetcher | `scripts/fetch-leaderboard.mjs` |
| Player totals | `data/leaderboard.json` |
| Data refresh | `.github/workflows/leaderboard.yml` |
| Domain / Pages | `CNAME`, `.nojekyll` |

## Hosting

Live at **https://zakandmilo.com**, served by **GitHub Pages** (deploy from a
branch, `/` root) with a GitHub-issued certificate. DNS is at GoDaddy: four apex
`A` records to GitHub's Pages IPs plus `www` as a `CNAME` to `hhulatt.github.io`.

```
midnight cron -> Action fetches Rainbet API -> commits data/leaderboard.json
              -> Pages rebuilds on the push -> site serves new totals
```

`CNAME` and `.nojekyll` at the repo root are what make that work: `CNAME` claims
the custom domain, `.nojekyll` stops Jekyll dropping underscore paths.

## Setup

1. **Add the API key.** Repo -> Settings -> Secrets and variables -> Actions ->
   New repository secret, named `RAINBET_API_KEY`. The refresh workflow fails
   loudly without it.
2. **Pages is already enabled.** Settings -> Pages -> Deploy from a branch ->
   the default branch -> `/ (root)`.
3. Trigger a first data pull from the Actions tab -> Refresh leaderboard -> Run
   workflow. GitHub Pages rebuilds on the resulting commit.

## How the totals are built

- **Start date:** `2026-08-14`, the first day with any weighted wager data. Both
  `2026-08-12` and `2026-08-13` return nothing.
- **Range ceiling:** the API silently returns an **empty list** for ranges longer
  than roughly 120 days — no error, just no rows. The all-time window passed that
  length in December 2026, so the script requests the span in 90-day chunks and
  merges per player.
- **Merging is exact:** per-player amounts across adjacent chunks sum to the cent
  to what a single request for the whole span returns (verified against 242
  players, $699,272.91, zero discrepancies).
- The script exits non-zero rather than publish an empty list, so a future change
  to the range ceiling fails loudly instead of silently emptying the page.

## Username privacy

Usernames are masked to first two and last two characters (`mrwilliams` → `mr******ms`)
before anything is written to disk, so full handles never reach the repo or the page.

Search still works: each row ships a truncated SHA-256 of the lowercased username, and
the browser hashes what the player types to find their own row. A player can confirm
their own position without the site revealing anyone else's identity.

## Local development

```bash
RAINBET_API_KEY=... node scripts/fetch-leaderboard.mjs   # refresh data
python3 -m http.server 8765                              # then open localhost:8765
```

Search needs a secure context (`localhost` or HTTPS) because it uses `crypto.subtle`.

## Update frequency

The workflow runs at `00:02` and `23:02` UTC so that one of the two lands on UK midnight
year-round in both GMT and BST; the other run is a harmless extra refresh. To refresh more
often, add another `cron` entry to `.github/workflows/leaderboard.yml` — the script is
idempotent and only commits when the numbers actually move.

# Game Launch

A desktop-first video game release tracker and discovery dashboard.

**Website:** https://axztan.github.io/Game-Launch/

## Features

- Upcoming games catalogue with search, platform filtering and sorting
- Popular upcoming games view
- Release calendar
- Browser-local watchlist
- Dark/light theme
- IGDB-backed catalogue refresh through GitHub Actions
- Catalogue-relative popularity scores when enough signals are available

## Hosting

The frontend is a static website designed for GitHub Pages. The data updater runs in GitHub Actions and writes the refreshed catalogue to `data/games.json`.

## One-time GitHub setup

In the repository, open **Settings → Secrets and variables → Actions** and add:

- `TWITCH_CLIENT_ID` — Twitch application Client ID
- `TWITCH_CLIENT_SECRET` — Twitch application Client Secret

Do not put either credential in HTML, CSS, JavaScript, JSON, or any committed file.

The workflow is `.github/workflows/deploy.yml`. It runs on pushes, manual dispatch, and an hourly schedule (minute 23 UTC). GitHub may delay scheduled workflows during busy periods.

## Run the updater locally (optional)

Python 3.12 or newer is recommended.

PowerShell:

```powershell
$env:TWITCH_CLIENT_ID = "your-client-id"
$env:TWITCH_CLIENT_SECRET = "your-client-secret"
python scripts/sync_catalogue.py
```

Do not commit credentials or a local `.env` file.

## Popularity score notes

Game Launch calculates a catalogue-relative score from available IGDB popularity primitive signals. The current initial weights are:

| Signal | Weight |
|---|---:|
| IGDB visits | 40% |
| IGDB Want to Play | 25% |
| Steam upcoming wishlists | 25% |
| Steam global top sellers | 10% |

Each available signal is normalized to a percentile within the current catalogue. A game needs at least two usable signals to receive a score. If a signal type is unavailable from IGDB, it is omitted and the remaining available weights are renormalized.

These scores are **Game Launch's own comparison scores**, not official IGDB PopScore values and not a ranking of every game in the market. Their coverage depends on which popularity primitives IGDB makes available for the games in the catalogue.

## Data quality

- Release dates and release statuses are taken from IGDB release-date records when available.
- The calendar only displays dates marked confirmed or estimated.
- Games without a reliable future release record may remain undated or unverified.
- Existing hand-written descriptions and other content are preserved when the updater refreshes a game.
- The updater excludes known alternate editions/ports whose original game release date is already in the past.

## Project structure

```text
.
├── .github/workflows/deploy.yml
├── assets/
│   ├── css/
│   ├── images/branding/
│   └── js/app.js
├── data/games.json
├── pages/
├── scripts/
│   ├── sync_catalogue.py
│   └── test_sync_catalogue.py
└── index.html
```

## License

MIT. See [LICENSE](LICENSE).
### IGDB rate limits

The catalogue updater spaces IGDB API requests and retries temporary HTTP 429/5xx responses with backoff. The scheduled workflow is hourly; GitHub may delay scheduled runs.

## Browser regression checks

With Node.js 20+ and Python installed, run `npm ci`, `npx playwright-core install chromium`, then `npm test`. The suite starts a local test server and checks the site on desktop and phone with different motion preferences. It uses a fixed sample catalogue and never deploys. Set `GAME_LAUNCH_BROWSER_CHANNEL` to `msedge` to use an installed Microsoft Edge instead of downloading Chromium.

## Release data review

Run `python scripts/audit_releases.py` before publishing. Add `--check-links` to check store URLs over HTTPS, or `--strict` to make outstanding review items fail the check.

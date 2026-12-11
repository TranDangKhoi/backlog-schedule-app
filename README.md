# 🎮 Backlog Scheduler

A small personal app to track your game backlog and plan **what** you'll play, **when**, and **for how long**.

📖 **[How it works / Cách hoạt động](docs/how-it-works.md)**: architecture, data model, scheduling math and the Steam lookup proxy (English + Tiếng Việt).

🖥️ **[Desktop app & security / Ứng dụng desktop & bảo mật](docs/desktop-app.md)**: how the desktop shortcut works and what keeps other computers and websites out (English + Tiếng Việt).

## Features

- **Backlog**: games with status (backlog / playing / paused / completed / dropped), priority, platforms and genres (multi-select tags with search, or type your own), estimated length, cover and notes. Sortable, searchable table with status tabs, each game's scheduled From/To dates, and the next free day for planning your next game.
- **No duplicates**: a game can't be added twice: same Steam game, or same title ignoring case, spacing, punctuation, accents and ™/®. The add form warns as you type, Steam suggestions you already have are marked "In backlog", and the Steam library import skips them.
- **Steam autocomplete**: type a title to get live suggestions from the Steam store. Picking one fills in the cover, genres, platform, release date and (with IGDB keys) hours to beat, and links the Steam page. Every field stays editable, and you can type any name, so unreleased or non-Steam games work too. With IGDB keys (below), games Steam doesn't sell (Minecraft, Epic exclusives like Alan Wake 2…) show up in the same list, marked **Not on Steam**, and picking one fills in their cover art, genres and release date.
- **Steam library import**: pick games you own on Steam (with their playtime, so you can spot the never-played ones) and add them to the backlog in one go. Needs a free Steam Web API key, see below.
- **Release dates**: games that aren't out yet show their release date, can't be scheduled before it (and "Close gaps" won't move them earlier), and appear in a **Releasing soon** card on the dashboard.
- **Prices**: each game can have a price and a sale %; the price you pay updates as you type the sale. Prices come from your **Steam store region (Ukraine, in ₴ UAH)** and are shown with their value in **Vietnamese đồng (≈ ₫)** at the day's exchange rate ([open.er-api.com](https://open.er-api.com), with [currency-api](https://github.com/fawazahmed0/exchange-api) as backup). Picking a Steam game fills in its price, and upcoming Steam games without a price get one automatically as soon as Steam opens pre-purchase (checked every 12 hours, or with **Check Steam prices** on the dashboard). A price you typed is never overwritten; **Get Steam price** in the game form replaces it on purpose. The **Releasing soon** card lists every upcoming game with its price. **Fill prices from Steam** on the Backlog page fills in every Steam game that has no price yet, in one go; the Backlog table has a sortable **Price** column.
- **Bought or not**: tick "I've bought this game" in the game form, or use **Mark as bought** in a game's ⋯ menu or on its page. Games still to buy get a **Not bought** badge, and their total (≈ ₫) shows on the dashboard's **Still to buy** card and above the Backlog table (with a filter to show only them). Games imported from your Steam library count as bought, and with a Steam key and profile set up, games in your Steam library are marked as bought automatically (when the app starts and every 12 hours, or with the button in Settings → Steam). It only ever marks games as bought, never the other way. To use another store or currency, change `STORE_COUNTRY` / `STORE_CURRENCY` / `DISPLAY_CURRENCY` in `packages/shared/src/prices.ts`.
- **Schedules**: "play X for N hours/day from date A to date B, on these weekdays". A game can have several schedules.
  - Live summary while you plan: number of play days and total hours.
  - **Fit to estimate**: sets the end date so the plan covers the hours left to beat the game.
  - **Overbooking warning** when a day goes over your daily gaming budget.
  - **Close gaps**: pulls upcoming plans earlier so each starts the day after the previous one ends. Each plan keeps its total playtime; you see a preview first.
- **Automatic play time**: no manual logging. Every scheduled day up to today counts as played at its hours/day, which drives progress and the projected finish date.
- **Dashboard**: today's plan, the next 7 days' load against your budget, games in progress with their projected finish date, and the highest-priority unscheduled games.
- **Calendar**: month view of what's planned each day, overbooked days highlighted, and time actually played.
- **Settings**: daily budget, first day of the week, light/dark/system theme, Steam profile, and JSON export/import. Saved in the database, so every browser and the desktop app share them.
- **Automatic backups**: a copy of the database once a day and right before any import, kept in `apps/server/data/backups/`.

## Tech stack

| Part     | Stack                                                                                        |
| -------- | -------------------------------------------------------------------------------------------- |
| Frontend | React 19, Vite, TanStack Router / Query / Form / Table, zustand, zod, shadcn/ui, Tailwind v4 |
| Backend  | [Hono](https://hono.dev) on Node, Drizzle ORM, zod validation                                |
| Database | **SQLite**: a single file, nothing to install                                                |
| Tooling  | pnpm workspaces, TypeScript, Prettier, oxlint                                                |

```
apps/
  server/   Hono API + SQLite (src/routes/*.ts = one file per resource)
  web/      React app (src/routes/*.tsx = one file per page)
packages/
  shared/   zod schemas + types used by both sides
```

## Getting started

Requires Node 22.9+ and pnpm.

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173. The API runs on port 3001 (127.0.0.1 only), and Vite proxies `/api` to it.

**Jump to code:** while the dev server is running, hold **Alt + Shift** (Option + Shift on Mac), hover any element and click it. Your editor opens at that component's source line ([code-inspector-plugin](https://www.npmjs.com/package/code-inspector-plugin), dev only).

The database is created automatically at `apps/server/data/backlog.db`, and migrations run on startup.

### Optional: IGDB (hours to beat, and games that aren't on Steam)

[IGDB](https://www.igdb.com) (free, run by Twitch) fills in "Hours to beat", and adds games Steam doesn't sell to the title search, with their cover art. It needs a free Twitch developer app:

1. Go to https://dev.twitch.tv/console/apps, log in, and click **Register Your Application**. Use any name, OAuth Redirect URL `http://localhost`, Category **Application Integration**, Client Type **Confidential**.
2. Open the app, copy the **Client ID**, click **New Secret** and copy the secret.
3. Put both values in `apps/server/.env` as `TWITCH_CLIENT_ID=` and `TWITCH_CLIENT_SECRET=` (copy `apps/server/.env.example` if you have no `.env` yet), then restart the app or `pnpm dev`.

Then picking a Steam suggestion fills in IGDB's "normal" time, and **Get from IGDB** under the field shows Rushed / Normal / 100% times to choose from. The title search also lists IGDB games that Steam didn't return. Without keys the app works the same, with Steam results only and a link to HowLongToBeat instead. `.env` is git-ignored.

### Optional: import your Steam library

1. Go to https://steamcommunity.com/dev/apikey and log in. For **Domain name** type `localhost`, accept the terms and click **Register**.
2. Put the key in `apps/server/.env` as `STEAM_API_KEY=...` (see `.env.example`) and restart.
3. In Steam, **Edit Profile → Privacy Settings → Game details** must be **Public**.
4. **Backlog → Import from Steam**, enter your profile link (or SteamID64), tick the games you want, **Add**.

Games already in your backlog (same Steam app) are hidden and never added twice. The key stays on the server: the browser never sees it.

### Backups

Every time the server starts (and every few hours while it runs) it saves a copy of the database as `apps/server/data/backups/backlog-YYYY-MM-DD.db`, at most one per day, keeping the last 14. **Settings → Import JSON** also saves a `…-before-restore.db` copy first (last 5 kept), so a wrong import can be undone. Settings → Backup lists them.

To restore a copy: close the app (or stop `pnpm dev`), replace `apps/server/data/backlog.db` with the backup file (rename it to `backlog.db`), and start again. Keep the old `backlog.db` somewhere until you're sure.

You can also export everything as JSON (**Settings → Export JSON**), handy for moving to another computer.

### Looking at the data

```bash
pnpm db:studio   # Drizzle Studio: a database browser in your web browser
```

Or open `backlog.db` with any SQLite viewer (for example the "SQLite Viewer" VS Code extension).

### Production-style run

```bash
pnpm build
pnpm start       # serves the API and the built UI on http://127.0.0.1:3001
```

### Desktop app (Windows)

```powershell
pnpm desktop:install   # run once (or double-click desktop\install-shortcut.cmd)
```

This puts a **Backlog Scheduler** shortcut on your desktop. Opening it builds the web app if the code changed, starts the server in the background, and opens the app in its own window (Chrome or Edge "app mode", with a separate profile: no extensions, no account sign-in, no sync). Closing the window stops the server. Logs go to `apps/server/data/desktop-*.log`.

### Security

The server only listens on `127.0.0.1`, so other computers on your network can't connect to it. It also rejects requests whose `Host` or `Origin` isn't local, so websites you visit can't read or change your data through your browser (DNS rebinding / CSRF). Don't expose it to the network: there are no accounts or passwords.

## Scripts

| Command            | What it does                                        |
| ------------------ | --------------------------------------------------- |
| `pnpm dev`         | Run API + web app with hot reload                   |
| `pnpm build`       | Build the web app                                   |
| `pnpm start`       | Run the API, also serving the built web app         |
| `pnpm typecheck`   | Type-check all packages                             |
| `pnpm lint`        | oxlint                                              |
| `pnpm format`      | Prettier                                            |
| `pnpm db:generate` | Create a migration after editing `src/db/schema.ts` |
| `pnpm db:studio`   | Browse the database                                 |

## API

| Method               | Path                                          | Notes                                                          |
| -------------------- | --------------------------------------------- | -------------------------------------------------------------- |
| GET / POST           | `/api/games`                                  | List includes `playedHours`, `scheduledFrom` / `scheduledTo`   |
| GET / PATCH / DELETE | `/api/games/:id`                              | GET includes schedules                                         |
| GET / POST           | `/api/schedules`                              | `?from=&to=&gameId=` (overlap filter)                          |
| PATCH / DELETE       | `/api/schedules/:id`                          |                                                                |
| GET                  | `/api/lookup/search?q=`                       | Live Steam search (proxied)                                    |
| GET                  | `/api/lookup/steam/:appId`                    | Steam details: cover, genres (+ SteamSpy tags), release        |
| GET                  | `/api/lookup/time-to-beat?steamAppId=&title=` | Hours to beat from IGDB (needs keys, see above)                |
| GET                  | `/api/lookup/igdb/:id`                        | A game's cover, genres and release date from IGDB (needs keys) |
| GET                  | `/api/prices/rate?from=UAH&to=VND`            | Exchange rate (cached 6 h)                                     |
| POST                 | `/api/prices/check?scope=upcoming\|all`       | Fill Steam prices for games that have none                     |
| POST                 | `/api/steam/sync-owned`                       | Mark games in your Steam library as bought                     |
| GET / POST           | `/api/backup/export`, `/import`               | JSON backup / restore (replaces all, incl. settings)           |
| GET                  | `/api/backup/auto`                            | Automatic database copies, newest first                        |
| GET / PATCH          | `/api/settings`                               | App settings (`settings: null` until first saved)              |
| GET                  | `/api/steam/library`                          | Your owned Steam games (needs `STEAM_API_KEY`)                 |
| POST                 | `/api/steam/import`                           | Add picked Steam games to the backlog (skips duplicates)       |

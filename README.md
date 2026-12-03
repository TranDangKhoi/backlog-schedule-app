# 🎮 Backlog Scheduler

A small personal app to track your game backlog and plan **what** you'll play, **when**, and **for how long**.

📖 **[How it works / Cách hoạt động](docs/how-it-works.md)**: architecture, data model, scheduling math and the Steam lookup proxy (English + Tiếng Việt).

## Features

- **Backlog**: games with status (backlog / playing / paused / completed / dropped), priority, platforms and genres (multi-select tags with search, or type your own), estimated length, cover and notes. Sortable, searchable table with status tabs, each game's scheduled From/To dates, and the next free day for planning your next game.
- **Steam autocomplete**: type a title to get live suggestions from the Steam store. Picking one fills in the cover, genres, platform and (with IGDB keys) hours to beat, and links the Steam page. Every field stays editable, and you can type any name, so unreleased or non-Steam games work too.
- **Schedules**: "play X for N hours/day from date A to date B, on these weekdays". A game can have several schedules.
  - Live summary while you plan: number of play days and total hours.
  - **Fit to estimate**: sets the end date so the plan covers the hours left to beat the game.
  - **Overbooking warning** when a day goes over your daily gaming budget.
  - **Close gaps**: pulls upcoming plans earlier so each starts the day after the previous one ends. Each plan keeps its total playtime; you see a preview first.
- **Automatic play time**: no manual logging. Every scheduled day up to today counts as played at its hours/day, which drives progress and the projected finish date.
- **Dashboard**: today's plan, the next 7 days' load against your budget, games in progress with their projected finish date, and the highest-priority unscheduled games.
- **Calendar**: month view of what's planned each day, overbooked days highlighted, and time actually played.
- **Settings**: daily budget, first day of the week, light/dark/system theme, and JSON export/import.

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

Open http://localhost:5173. The API runs on port 3001, and Vite proxies `/api` to it.

**Jump to code:** while the dev server is running, hold **Alt + Shift** (Option + Shift on Mac), hover any element and click it. Your editor opens at that component's source line ([code-inspector-plugin](https://www.npmjs.com/package/code-inspector-plugin), dev only).

The database is created automatically at `apps/server/data/backlog.db`, and migrations run on startup.

### Optional: hours to beat from IGDB

"Hours to beat" can fill itself in from [IGDB](https://www.igdb.com) (free, run by Twitch). It needs a free Twitch developer app:

1. Go to https://dev.twitch.tv/console/apps, log in, and click **Register Your Application**. Use any name, OAuth Redirect URL `http://localhost`, Category **Application Integration**, Client Type **Confidential**.
2. Open the app, copy the **Client ID**, click **New Secret** and copy the secret.
3. Copy `apps/server/.env.example` to `apps/server/.env`, paste both values, and restart `pnpm dev`.

Then picking a Steam suggestion fills in IGDB's "normal" time, and **Get from IGDB** under the field shows Rushed / Normal / 100% times to choose from. Without keys the app works the same, with a link to HowLongToBeat instead. `.env` is git-ignored.

### Looking at the data

```bash
pnpm db:studio   # Drizzle Studio: a database browser in your web browser
```

Or open `backlog.db` with any SQLite viewer (for example the "SQLite Viewer" VS Code extension). To back up, copy the file or use **Settings → Export JSON**.

### Production-style run

```bash
pnpm build
pnpm start       # serves the API and the built UI on http://localhost:3001
```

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

| Method               | Path                                          | Notes                                                        |
| -------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| GET / POST           | `/api/games`                                  | List includes `playedHours`, `scheduledFrom` / `scheduledTo` |
| GET / PATCH / DELETE | `/api/games/:id`                              | GET includes schedules                                       |
| GET / POST           | `/api/schedules`                              | `?from=&to=&gameId=` (overlap filter)                        |
| PATCH / DELETE       | `/api/schedules/:id`                          |                                                              |
| GET                  | `/api/lookup/search?q=`                       | Live Steam search (proxied)                                  |
| GET                  | `/api/lookup/steam/:appId`                    | Steam details: cover, genres (+ SteamSpy tags), release      |
| GET                  | `/api/lookup/time-to-beat?steamAppId=&title=` | Hours to beat from IGDB (needs keys, see above)              |
| GET / POST           | `/api/backup/export`, `/import`               | JSON backup / restore (replaces all)                         |

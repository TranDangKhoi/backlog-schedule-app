# How it works · Cách hoạt động

**[English](#english)** · **[Tiếng Việt](#tiếng-việt)**

---

<a id="english"></a>

# 🇬🇧 English

## 1. The big picture

The app has two parts: a **React web app** and a small **Hono API**. Both are written in TypeScript and live in one pnpm workspace. All data goes into one **SQLite file**.

```mermaid
flowchart LR
    B["Browser<br/>React app"] -- "/api/*" --> V["Vite dev server<br/>:5173"]
    V -- "proxy" --> H["Hono API<br/>:3001"]
    H -- "Drizzle ORM" --> D[("SQLite<br/>apps/server/data/backlog.db")]
    H -- "fetch (lookup only)" --> S["Steam Store API"]
```

- **In development** (`pnpm dev`), Vite serves the UI on `:5173` and forwards every `/api/*` request to Hono on `:3001`. The browser only ever talks to one origin, so there are no CORS problems.
- **In production** (`pnpm build && pnpm start`), Hono serves both the API and the built UI from `:3001`. Any unknown path returns `index.html`, so deep links like `/games/5` still work.

## 2. Repository layout

```
apps/
  server/
    src/index.ts          entry: start DB, mount routes, serve static files
    src/db/schema.ts      the 3 tables (Drizzle)
    src/db/index.ts       opens SQLite + runs migrations on startup
    src/routes/*.ts       one file per resource: games, schedules, lookup, backup
    src/lib.ts            validate() helper, 404 helper
    drizzle/              generated SQL migrations (committed)
  web/
    src/router.tsx        every route in one file
    src/routes/*.tsx      one file per page
    src/components/       forms, dialogs, badges, skeletons (+ ui/ = shadcn)
    src/lib/api.ts        typed fetch client
    src/lib/queries.ts    TanStack Query keys + mutations
    src/lib/schedule.ts   pure scheduling math (no React)
    src/store/settings.ts zustand store (UI preferences)
packages/
  shared/src/index.ts     zod schemas + types used by BOTH server and web
```

## 3. Data model

| Table       | What it stores                                                      | Key columns                                                               |
| ----------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `games`     | Your backlog                                                        | `title`, `status`, `priority`, `estimatedHours`, `coverUrl`, `steamAppId` |
| `schedules` | A **plan**: "play game X for N h/day from A to B on these weekdays" | `gameId`, `startDate`, `endDate`, `hoursPerDay`, `weekdays` (JSON array)  |

Design choices:

- **Dates are `YYYY-MM-DD` strings**, not timestamps. A "day" is a calendar day, so there are no timezone surprises. These strings also sort and compare correctly as plain text (`'2026-12-03' < '2026-12-20'`), which keeps the SQL and JS simple.
- **`weekdays`** is a JSON array of `0`–`6` (Sunday = 0, the same as `Date.getDay()`).
- Deleting a game **cascades** to its schedules (foreign key with `ON DELETE CASCADE`).
- **Played hours are never logged by hand.** They're derived from the schedules: every scheduled day from a schedule's start date **up to and including today** counts as played, at that schedule's hours/day (`packages/shared/src/played.ts`). So a plan of 2h/day starting Dec 1 shows 6h played on Dec 3.
- `playedHours`, `scheduleCount`, `scheduledFrom` (earliest start) and `scheduledTo` (latest end) are **not stored**. The games route computes them in TypeScript from the schedules on every request, so they can never drift out of sync.

**Migrations:** after editing `schema.ts`, run `pnpm db:generate`. That writes a SQL file into `apps/server/drizzle/`. The server applies any pending migrations **every time it starts**, so there's never a manual setup step.

## 4. Life of a request

Example: you click "Add to schedule".

```mermaid
sequenceDiagram
    participant F as Form (TanStack Form)
    participant Q as TanStack Query
    participant A as Hono route
    participant DB as SQLite
    F->>F: validate each field (zod schemas from @backlog/shared)
    F->>Q: useSaveSchedule().mutateAsync(data)
    Q->>A: POST /api/schedules (JSON)
    A->>A: validate('json', ScheduleInput), same zod schema again
    A->>DB: INSERT via Drizzle
    DB-->>A: new row
    A-->>Q: 201 + JSON
    Q->>Q: invalidateQueries(), so every list refetches
    Q-->>F: toast "Schedule added", close dialog
```

- **One schema, two checks.** `packages/shared` defines `GameInput`, `ScheduleInput` and others. The form uses them for instant feedback, and the server uses the _same_ schemas to reject bad input. Errors come back as `{ error, issues: { field: [messages] } }`.
- **Invalidate everything after a mutation.** The data is small and closely linked: a schedule changes a game's played hours and dates, and deleting a game removes its schedules. So every mutation simply refetches all queries. It's a little wasteful but always correct, and for a personal app the cost is negligible.

## 5. Frontend building blocks

| Concern       | Tool                | Where / how                                                                                                                                                  |
| ------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Routing       | TanStack Router     | `router.tsx`, code-based. Filters (`?status=`, `?q=`, `?month=`) are zod-validated **search params**, so they survive reloads and can be bookmarked.         |
| Server data   | TanStack Query      | `queries.ts`: `gameQueries.list()`, `scheduleQueries.list({from,to})`, …                                                                                     |
| Forms         | TanStack Form       | One component per dialog. Validators per field, mostly reused from shared zod schemas.                                                                       |
| Tables        | TanStack Table      | Backlog page: sorting, a global search across title/platform/genre/notes, and a status filter.                                                               |
| Settings      | zustand + `persist` | Daily budget, first day of the week, theme, Steam profile. Saved in the DB (`/api/settings`); `localStorage` keeps a copy only so the theme loads instantly. |
| Dialog state  | `useDialog()` hook  | Keeps the dialog's data while it animates closed, so the content doesn't flicker.                                                                            |
| Form messages | `Field` component   | Every field reserves one line for its error/hint, so an error never shifts the layout or misaligns side-by-side fields.                                      |
| Loading state | Skeletons           | Pages render placeholders until **all** of their queries have loaded, so they never flash zeros or "empty".                                                  |

> ⚠️ **TanStack Table gotcha:** `data` and `state` must be **stable references**. Passing `data = []` (a new array on every render) or an inline `columnFilters: [...]` makes the table reset and re-render forever. That's why `games.tsx` uses a module-level `NO_GAMES` constant and a `useMemo` for `columnFilters`.

## 6. Scheduling math (`apps/web/src/lib/schedule.ts`)

These are plain functions with no React and no fetching, so they're easy to read and test.

- **`isScheduledOn(schedule, day)`**: true if `day` is within `[startDate, endDate]` **and** falls on one of the schedule's weekdays.
- **`dailyLoad(schedules, from, to)`**: for every day in the range, which schedules are active and the total hours. The calendar, the 7-day chart and the overbooking check all use it.
- **`findOverbookedDays(plan, others, budget)`**: days where your new plan plus existing plans exceed your daily budget. This powers the ⚠️ warning in the schedule form.
- **`projectFinishDate(remaining, schedules)`**: walks forward from **tomorrow** (today already counts as played), subtracting each scheduled day's hours from what's left to beat the game. The first day it reaches ≤ 0 is the projected finish. If the schedules run out first, it returns `null` ("not enough scheduled").
- **`suggestEndDate(start, hoursPerDay, weekdays, hoursNeeded)`**: the reverse. It finds the end date where the plan exactly covers the remaining hours. This is the **"Fit to estimate"** button.
- **`planGapClosing(schedules, today)`** (in `packages/shared/src/gaps.ts`): the **"Close gaps"** button. It walks all plans in start-date order and pulls each plan that **hasn't started yet** back to the day after the latest end so far (never earlier than tomorrow). A moved plan keeps its hours/day, weekdays and **number of play days**, so its total playtime is unchanged and it just finishes earlier. Plans that already started stay put (moving them would change hours already counted as played), and plans overlapping the previous one (parallel play) are left alone. `GET /api/schedules/gaps` returns the preview; `POST /api/schedules/close-gaps` recomputes and applies it in one transaction.

## 7. ⭐ The Steam lookup proxy

This is the most interesting part of the app. When you type a game title, you get **live suggestions from the Steam store**, and picking one fills in the cover, genre and platform. It uses no API key, no stored game catalogue, and no third-party database.

### 7.1 Why a proxy?

Steam's store API is public, but it **doesn't send CORS headers**, so a browser isn't allowed to call it directly. Our own server isn't a browser, so it can. The flow is therefore:

```
Browser  ──►  /api/lookup/...  (our Hono server)  ──►  store.steampowered.com/api/...
```

The browser only ever talks to our server. The server forwards the call to Steam, cleans up the answer, and returns a small typed result.

### 7.2 Two Steam endpoints, two steps

| Our endpoint                   | Steam endpoint                             | Returns                                              |
| ------------------------------ | ------------------------------------------ | ---------------------------------------------------- |
| `GET /api/lookup/search?q=…`   | `/api/storesearch/?term=…&l=english&cc=US` | `[{ steamAppId, name, thumbnail }]`                  |
| `GET /api/lookup/steam/:appId` | `/api/appdetails?appids=…&l=english&cc=US` | `{ name, coverUrl, genre, releaseDate, comingSoon }` |

**Why not just build the cover URL from the app ID?** It used to be `…/steam/apps/{id}/header.jpg`. Newer Steam games now put a **content hash in the image path** (e.g. `…/apps/2622380/8ebc42…/capsule.jpg`), so a hand-built URL breaks for recent releases. `appdetails` returns the authoritative `header_image` URL, so we ask Steam for it instead of guessing.

That's why there are two steps: **search** (fast, light, on every pause in typing) → **details** (once, only for the game you actually pick).

### 7.3 Full flow

```mermaid
sequenceDiagram
    actor U as You
    participant I as GameTitleInput
    participant Q as TanStack Query
    participant H as Hono /api/lookup
    participant S as Steam Store API

    U->>I: type "hollow kn"
    Note over I: debounce 300 ms<br/>(no request per keystroke)
    I->>Q: lookupQueries.search("hollow kn")
    Q->>H: GET /api/lookup/search?q=hollow%20kn
    H->>S: GET /storesearch/?term=hollow%20kn
    S-->>H: items[] (games, DLC, soundtracks…)
    H->>H: keep type=app, drop soundtracks, map to {steamAppId,name,thumbnail}
    H-->>Q: suggestions
    Q-->>I: show dropdown (thumbnail + name)

    U->>I: pick "Hollow Knight: Silksong"
    I->>I: title, steamAppId, coverUrl = small thumbnail, add "Steam" to platforms
    I->>H: GET /api/lookup/steam/1030300
    H->>S: GET /appdetails?appids=1030300
    S-->>H: header_image, genres, release_date (+ user tags from SteamSpy)
    H-->>I: { coverUrl, genre, releaseDate, comingSoon }
    I->>I: swap in full cover (unless you edited it), up to 5 genres (if empty)
    Note over I: toast if the game isn't released yet
```

### 7.4 The details that make it feel good

**Server side (`apps/server/src/routes/lookup.ts`):**

- **Short timeout + one retry.** In testing, about 1 in 3 Steam requests sometimes stalled for ~19 s while the others answered in ~0.3 s. Each attempt therefore has a **4 s** `AbortSignal.timeout`, with one automatic retry. Worst case is ~8 s; typical is well under 1 s.
- **Clean errors.** If Steam is down, the API returns `502 { error: "Could not reach Steam right now" }`. The UI shows "Steam search is unavailable. You can still type the name." Nothing else breaks.
- **Noise filtering.** Search results include soundtracks. A regex `/soundtrack|\bOST\b/i` removes them. The `\b` (word boundary) matters: without it, "Gh**ost** of Tsushima" would be hidden too.
- **Always fresh.** The server keeps **no cache**, so every search hits Steam live. New releases and newly announced games show up immediately.
- **Input validation.** `q` must be 2–100 characters, and `:id` must be a positive integer. Both are checked by zod before anything is sent to Steam.

**Client side (`apps/web/src/components/game-title-input.tsx`):**

- **Debounce (300 ms) + minimum 2 characters**, via `useDebouncedValue`. Typing "elden ring" sends about 1–2 requests, not 10.
- **TanStack Query** caches each search term for 60 s, so going back to "hollow" is instant. Its `AbortSignal` is passed through to `fetch`, which cancels outdated requests.
- **It's still a plain text field.** You never _have_ to pick a suggestion. Unreleased games, console exclusives (not on Steam), or a name you prefer all work fine. Picking a suggestion is just a shortcut.
- **Keyboard support:** ↑/↓ to move, Enter to pick, Esc closes **only the list** (`stopPropagation`, so the dialog stays open). Without a highlighted suggestion, Enter submits the form as usual.
- **Popover tricks:** `onOpenAutoFocus` is prevented so focus stays in the input. `onMouseDown` + `preventDefault` on each option stops the input from losing focus before the click registers.

**Filling the form (`applySteamGame` in `game-form-dialog.tsx`):**

1. Right away: set `title`, `steamAppId`, and `coverUrl` = the small search thumbnail, so you see a picture instantly. Set `platform` = `PC` if empty.
2. Then fetch details and **only overwrite what's safe**:
   - `coverUrl` is replaced with the full header image **only if it's still the thumbnail we set**. If you pasted your own URL in the meantime, yours wins.
   - `genre` is filled **only if empty**.
3. If `comingSoon` is true, a toast tells you the release date.
4. Every field stays editable. **"Unlink"** clears `steamAppId`, and you can paste any cover URL to override the image.

### 7.5 Known limits

- **Steam only.** Nintendo/PlayStation exclusives won't be suggested. Type them in manually.
- These Steam endpoints are **public but undocumented**. They've been stable for years, but Steam could change them. If that happens, only `lookup.ts` needs fixing, and the rest of the app keeps working.
- Results use the **US store** (`cc=US`). Games that are region-locked elsewhere might not appear.

## 8. Dev notes & gotchas

- `pnpm dev` runs `server` and `web` in parallel. The root scripts list the packages explicitly (`--filter server --filter web`). A recursive `-r` would include the root package itself, which then runs itself in a loop.
- The server's dev watcher is **Node's built-in `node --watch --import tsx`**. `tsx watch` hangs on Windows when pnpm runs it in parallel.
- If you see `Port 3001 is already in use`, an old server is still running. Stop it, or start with a different `PORT` and update the proxy target in `apps/web/vite.config.ts`.
- **Click-to-source:** in dev, hold **Alt + Shift** (Option + Shift on Mac) and click any element to open its source line in your editor. This is `code-inspector-plugin` in `apps/web/vite.config.ts`; it's dev-only and not included in the production build.
- To look at the data, run `pnpm db:studio` or open `apps/server/data/backlog.db` in any SQLite viewer. To back up, copy that file or use **Settings → Export JSON**.

---

<a id="tiếng-việt"></a>

# 🇻🇳 Tiếng Việt

## 1. Tổng quan

Ứng dụng gồm hai phần: **web app React** và một **API Hono** nhỏ. Cả hai đều viết bằng TypeScript và nằm chung một pnpm workspace. Toàn bộ dữ liệu được lưu trong **một file SQLite**.

```mermaid
flowchart LR
    B["Trình duyệt<br/>React app"] -- "/api/*" --> V["Vite dev server<br/>:5173"]
    V -- "proxy" --> H["Hono API<br/>:3001"]
    H -- "Drizzle ORM" --> D[("SQLite<br/>apps/server/data/backlog.db")]
    H -- "fetch (chỉ khi tra cứu)" --> S["Steam Store API"]
```

- **Khi phát triển** (`pnpm dev`): Vite phục vụ giao diện ở cổng `:5173` và chuyển tiếp mọi request `/api/*` sang Hono ở `:3001`. Trình duyệt chỉ làm việc với một origin duy nhất nên không gặp lỗi CORS.
- **Khi chạy production** (`pnpm build && pnpm start`): Hono phục vụ cả API lẫn giao diện đã build ở `:3001`. Đường dẫn nào không khớp sẽ trả về `index.html`, nên các link sâu như `/games/5` vẫn mở được.

## 2. Cấu trúc thư mục

```
apps/
  server/
    src/index.ts          điểm khởi động: mở DB, gắn routes, phục vụ file tĩnh
    src/db/schema.ts      3 bảng dữ liệu (Drizzle)
    src/db/index.ts       mở SQLite + chạy migration khi khởi động
    src/routes/*.ts       mỗi file một resource: games, schedules, lookup, backup
    src/lib.ts            helper validate(), helper 404
    drizzle/              các file migration SQL đã sinh (có commit)
  web/
    src/router.tsx        toàn bộ route trong một file
    src/routes/*.tsx      mỗi file một trang
    src/components/       form, dialog, badge, skeleton (+ ui/ = shadcn)
    src/lib/api.ts        client fetch có kiểu
    src/lib/queries.ts    query key + mutation của TanStack Query
    src/lib/schedule.ts   logic tính lịch thuần (không dùng React)
    src/store/settings.ts store zustand (tuỳ chọn giao diện)
packages/
  shared/src/index.ts     schema zod + kiểu dữ liệu dùng chung cho CẢ server và web
```

## 3. Mô hình dữ liệu

| Bảng        | Lưu gì                                                                        | Cột chính                                                                 |
| ----------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `games`     | Backlog của bạn                                                               | `title`, `status`, `priority`, `estimatedHours`, `coverUrl`, `steamAppId` |
| `schedules` | Một **kế hoạch**: "chơi game X, N giờ/ngày, từ ngày A đến B, vào các thứ này" | `gameId`, `startDate`, `endDate`, `hoursPerDay`, `weekdays` (mảng JSON)   |

Các lựa chọn thiết kế:

- **Ngày được lưu dạng chuỗi `YYYY-MM-DD`**, không phải timestamp. "Một ngày" là một ngày trên lịch nên không bị lệch múi giờ. Chuỗi kiểu này còn so sánh và sắp xếp đúng như văn bản thường (`'2026-12-03' < '2026-12-20'`), giúp SQL và JS gọn hơn.
- **`weekdays`** là mảng JSON gồm các số `0`–`6` (Chủ nhật = 0, giống `Date.getDay()`).
- Xoá một game sẽ **tự động xoá theo** các lịch của nó (khoá ngoại với `ON DELETE CASCADE`).
- **Số giờ đã chơi không cần ghi tay.** Nó được tính từ lịch: mỗi ngày có lịch, từ ngày bắt đầu **cho tới hết hôm nay**, được tính là đã chơi với số giờ/ngày của lịch đó (`packages/shared/src/played.ts`). Ví dụ lịch 2 giờ/ngày bắt đầu từ 1/12 thì tới ngày 3/12 sẽ hiện 6 giờ đã chơi.
- `playedHours`, `scheduleCount`, `scheduledFrom` (ngày bắt đầu sớm nhất) và `scheduledTo` (ngày kết thúc muộn nhất) **không được lưu**. Route games tính chúng bằng TypeScript từ danh sách lịch ở mỗi request, nên không bao giờ bị lệch.

**Migration:** sau khi sửa `schema.ts`, chạy `pnpm db:generate` để sinh file SQL vào `apps/server/drizzle/`. Server tự áp dụng các migration còn thiếu **mỗi lần khởi động**, nên không có bước cài đặt thủ công nào.

## 4. Vòng đời của một request

Ví dụ: bạn bấm "Add to schedule".

```mermaid
sequenceDiagram
    participant F as Form (TanStack Form)
    participant Q as TanStack Query
    participant A as Route Hono
    participant DB as SQLite
    F->>F: kiểm tra từng field (schema zod từ @backlog/shared)
    F->>Q: useSaveSchedule().mutateAsync(data)
    Q->>A: POST /api/schedules (JSON)
    A->>A: validate('json', ScheduleInput), kiểm tra lại bằng đúng schema đó
    A->>DB: INSERT qua Drizzle
    DB-->>A: dòng mới
    A-->>Q: 201 + JSON
    Q->>Q: invalidateQueries(), mọi danh sách tải lại
    Q-->>F: toast "Schedule added", đóng dialog
```

- **Một schema, kiểm tra hai lần.** `packages/shared` định nghĩa `GameInput`, `ScheduleInput`… Form dùng chúng để báo lỗi ngay lập tức, còn server dùng _chính các schema đó_ để từ chối dữ liệu sai. Lỗi trả về có dạng `{ error, issues: { field: [messages] } }`.
- **Làm mới toàn bộ sau mỗi thay đổi.** Dữ liệu nhỏ và liên quan chặt với nhau: một lịch làm đổi số giờ đã chơi và ngày của game, xoá game thì xoá luôn lịch của nó. Vì vậy mọi mutation đều tải lại tất cả query. Hơi thừa nhưng luôn đúng, và với app cá nhân thì chi phí gần như bằng không.

## 5. Các thành phần frontend

| Việc cần làm         | Công cụ             | Ở đâu / cách dùng                                                                                                                                                            |
| -------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Điều hướng           | TanStack Router     | `router.tsx`, khai báo bằng code. Bộ lọc (`?status=`, `?q=`, `?month=`) là **search param** được kiểm tra bằng zod, nên vẫn giữ nguyên khi tải lại trang và có thể bookmark. |
| Dữ liệu từ server    | TanStack Query      | `queries.ts`: `gameQueries.list()`, `scheduleQueries.list({from,to})`, …                                                                                                     |
| Form                 | TanStack Form       | Mỗi dialog một component. Validator theo từng field, phần lớn tái sử dụng schema zod dùng chung.                                                                             |
| Bảng                 | TanStack Table      | Trang Backlog: sắp xếp, tìm kiếm trên tên/nền tảng/thể loại/ghi chú, lọc theo trạng thái.                                                                                    |
| Cài đặt              | zustand + `persist` | Giờ chơi tối đa mỗi ngày, ngày đầu tuần, theme, hồ sơ Steam. Lưu trong DB (`/api/settings`); `localStorage` chỉ giữ bản sao để theme hiện ngay.                              |
| Trạng thái dialog    | hook `useDialog()`  | Giữ dữ liệu của dialog trong lúc nó đang đóng (có animation), nên nội dung không bị nháy.                                                                                    |
| Thông báo trong form | component `Field`   | Mỗi field luôn chừa sẵn một dòng cho lỗi/gợi ý, nên khi lỗi xuất hiện bố cục không bị xô lệch.                                                                               |
| Trạng thái đang tải  | Skeleton            | Trang hiển thị khung chờ cho tới khi **tất cả** query đã tải xong, nên không bao giờ hiện số 0 hay "trống" sai.                                                              |

> ⚠️ **Lưu ý với TanStack Table:** `data` và `state` phải là **tham chiếu ổn định**. Truyền `data = []` (mảng mới mỗi lần render) hoặc `columnFilters: [...]` viết inline sẽ khiến bảng reset và render lại mãi không dừng. Vì thế `games.tsx` dùng hằng `NO_GAMES` khai báo ngoài component và `useMemo` cho `columnFilters`.

## 6. Logic tính lịch (`apps/web/src/lib/schedule.ts`)

Đây là các hàm thuần, không dùng React và không gọi API, nên dễ đọc và dễ test.

- **`isScheduledOn(schedule, day)`**: đúng nếu `day` nằm trong `[startDate, endDate]` **và** rơi vào một trong các thứ đã chọn.
- **`dailyLoad(schedules, from, to)`**: với mỗi ngày trong khoảng, cho biết những lịch nào đang chạy và tổng số giờ. Lịch tháng, biểu đồ 7 ngày và cảnh báo quá tải đều dùng hàm này.
- **`findOverbookedDays(plan, others, budget)`**: các ngày mà kế hoạch mới cộng với kế hoạch cũ vượt quá số giờ chơi tối đa mỗi ngày. Đây là nguồn của cảnh báo ⚠️ trong form lịch.
- **`projectFinishDate(remaining, schedules)`**: đi từ **ngày mai** về phía trước (hôm nay đã được tính là đã chơi), mỗi ngày có lịch thì trừ số giờ đó vào số giờ còn lại để phá đảo. Ngày đầu tiên số giờ còn lại ≤ 0 là ngày dự kiến hoàn thành. Nếu hết lịch mà vẫn chưa đủ thì trả về `null` ("chưa lên lịch đủ").
- **`suggestEndDate(start, hoursPerDay, weekdays, hoursNeeded)`**: làm ngược lại, tìm ngày kết thúc sao cho kế hoạch vừa đủ số giờ còn lại. Đây chính là nút **"Fit to estimate"**.
- **`planGapClosing(schedules, today)`** (trong `packages/shared/src/gaps.ts`): đây là nút **"Close gaps"**. Hàm duyệt mọi lịch theo ngày bắt đầu và kéo mỗi lịch **chưa bắt đầu** lên ngày ngay sau ngày kết thúc muộn nhất trước đó (không sớm hơn ngày mai). Lịch được dời giữ nguyên số giờ/ngày, các thứ trong tuần và **số ngày chơi**, nên tổng thời gian chơi không đổi, chỉ kết thúc sớm hơn. Lịch đã bắt đầu thì giữ nguyên (dời chúng sẽ làm đổi số giờ đã tính là đã chơi), và lịch chạy song song với lịch trước cũng không bị đụng tới. `GET /api/schedules/gaps` trả về bản xem trước; `POST /api/schedules/close-gaps` tính lại và áp dụng trong một transaction.

## 7. ⭐ Proxy tra cứu Steam

Đây là phần thú vị nhất của ứng dụng. Khi bạn gõ tên game, app hiện **gợi ý trực tiếp từ cửa hàng Steam**. Chọn một gợi ý thì ảnh bìa, thể loại và nền tảng được điền sẵn. Không cần API key, không lưu danh sách game nào, và không dùng database của bên thứ ba.

### 7.1 Tại sao phải dùng proxy?

API cửa hàng của Steam là công khai, nhưng **không trả về header CORS**, nên trình duyệt không được phép gọi trực tiếp. Server của chúng ta không phải trình duyệt nên gọi được. Luồng đi như sau:

```
Trình duyệt  ──►  /api/lookup/...  (server Hono)  ──►  store.steampowered.com/api/...
```

Trình duyệt chỉ nói chuyện với server của mình. Server gọi sang Steam, làm gọn kết quả và trả về một object nhỏ có kiểu rõ ràng.

### 7.2 Hai endpoint Steam, hai bước

| Endpoint của mình              | Endpoint Steam                             | Trả về                                               |
| ------------------------------ | ------------------------------------------ | ---------------------------------------------------- |
| `GET /api/lookup/search?q=…`   | `/api/storesearch/?term=…&l=english&cc=US` | `[{ steamAppId, name, thumbnail }]`                  |
| `GET /api/lookup/steam/:appId` | `/api/appdetails?appids=…&l=english&cc=US` | `{ name, coverUrl, genre, releaseDate, comingSoon }` |

**Sao không tự ghép URL ảnh bìa từ app ID?** Trước đây URL có dạng `…/steam/apps/{id}/header.jpg`. Các game Steam mới giờ có thêm **mã hash trong đường dẫn ảnh** (ví dụ `…/apps/2622380/8ebc42…/capsule.jpg`), nên URL tự ghép sẽ hỏng với game mới. `appdetails` trả về URL `header_image` chính xác, nên ta hỏi Steam thay vì tự đoán.

Đó là lý do có hai bước: **tìm kiếm** (nhanh, nhẹ, chạy mỗi khi bạn ngừng gõ) → **chi tiết** (một lần, chỉ cho game bạn thực sự chọn).

### 7.3 Luồng đầy đủ

```mermaid
sequenceDiagram
    actor U as Bạn
    participant I as GameTitleInput
    participant Q as TanStack Query
    participant H as Hono /api/lookup
    participant S as Steam Store API

    U->>I: gõ "hollow kn"
    Note over I: debounce 300 ms<br/>(không gửi request mỗi phím)
    I->>Q: lookupQueries.search("hollow kn")
    Q->>H: GET /api/lookup/search?q=hollow%20kn
    H->>S: GET /storesearch/?term=hollow%20kn
    S-->>H: items[] (game, DLC, nhạc nền…)
    H->>H: giữ type=app, bỏ soundtrack, đổi sang {steamAppId,name,thumbnail}
    H-->>Q: danh sách gợi ý
    Q-->>I: hiện dropdown (ảnh nhỏ + tên)

    U->>I: chọn "Hollow Knight: Silksong"
    I->>I: title, steamAppId, coverUrl = ảnh nhỏ, thêm "Steam" vào platforms
    I->>H: GET /api/lookup/steam/1030300
    H->>S: GET /appdetails?appids=1030300
    S-->>H: header_image, genres, release_date (+ tag người dùng từ SteamSpy)
    H-->>I: { coverUrl, genre, releaseDate, comingSoon }
    I->>I: thay bằng ảnh bìa lớn (nếu bạn chưa sửa), tối đa 5 genre (nếu trống)
    Note over I: hiện toast nếu game chưa phát hành
```

### 7.4 Những chi tiết giúp trải nghiệm mượt

**Phía server (`apps/server/src/routes/lookup.ts`):**

- **Timeout ngắn + thử lại một lần.** Khi test, khoảng 1/3 số request tới Steam thỉnh thoảng bị treo ~19 giây, trong khi các request khác trả về trong ~0,3 giây. Vì vậy mỗi lần gọi có `AbortSignal.timeout` **4 giây**, và tự động thử lại một lần. Trường hợp xấu nhất ~8 giây; thường thì dưới 1 giây.
- **Lỗi rõ ràng.** Nếu Steam sập, API trả `502 { error: "Could not reach Steam right now" }`. Giao diện hiện "Steam search is unavailable. You can still type the name." Không có gì khác bị hỏng.
- **Lọc kết quả rác.** Kết quả tìm kiếm có cả album nhạc nền. Regex `/soundtrack|\bOST\b/i` loại chúng ra. `\b` (ranh giới từ) rất quan trọng: thiếu nó thì "Gh**ost** of Tsushima" cũng bị ẩn.
- **Luôn mới nhất.** Server **không cache** gì cả, mỗi lần tìm đều hỏi thẳng Steam. Game mới phát hành hay mới công bố sẽ xuất hiện ngay.
- **Kiểm tra đầu vào.** `q` phải dài 2–100 ký tự, và `:id` phải là số nguyên dương. Cả hai được zod kiểm tra trước khi gửi bất cứ gì sang Steam.

**Phía client (`apps/web/src/components/game-title-input.tsx`):**

- **Debounce 300 ms + tối thiểu 2 ký tự**, qua `useDebouncedValue`. Gõ "elden ring" chỉ gửi khoảng 1–2 request, không phải 10.
- **TanStack Query** cache mỗi từ khoá trong 60 giây, nên quay lại "hollow" là hiện ngay. `AbortSignal` của nó được truyền xuống `fetch` để huỷ các request đã lỗi thời.
- **Vẫn là một ô nhập chữ bình thường.** Bạn không _bắt buộc_ phải chọn gợi ý. Game chưa ra, game độc quyền console (không có trên Steam), hay một cái tên bạn thích đều nhập được. Chọn gợi ý chỉ là lối tắt.
- **Hỗ trợ bàn phím:** ↑/↓ để di chuyển, Enter để chọn, Esc chỉ đóng **danh sách** (`stopPropagation`, nên dialog vẫn mở). Nếu không có gợi ý nào đang được chọn, Enter vẫn submit form như bình thường.
- **Mẹo với Popover:** chặn `onOpenAutoFocus` để focus vẫn ở ô nhập. `onMouseDown` + `preventDefault` trên mỗi gợi ý giúp ô nhập không mất focus trước khi cú click được ghi nhận.

**Điền form (`applySteamGame` trong `game-form-dialog.tsx`):**

1. Ngay lập tức: đặt `title`, `steamAppId`, và `coverUrl` = ảnh nhỏ từ kết quả tìm kiếm, để bạn thấy hình ngay. Đặt `platform` = `PC` nếu đang trống.
2. Sau đó lấy chi tiết và **chỉ ghi đè những gì an toàn**:
   - `coverUrl` được thay bằng ảnh header lớn **chỉ khi nó vẫn là ảnh nhỏ ta vừa đặt**. Nếu trong lúc đó bạn đã dán URL của mình thì URL của bạn được giữ.
   - `genre` chỉ được điền **khi đang trống**.
3. Nếu `comingSoon` là true, một toast sẽ báo ngày phát hành.
4. Mọi field vẫn sửa được. **"Unlink"** xoá `steamAppId`, và bạn có thể dán URL ảnh bất kỳ để thay ảnh bìa.

### 7.5 Giới hạn

- **Chỉ có game trên Steam.** Game độc quyền Nintendo/PlayStation sẽ không được gợi ý, bạn tự gõ tên.
- Các endpoint Steam này **công khai nhưng không có tài liệu chính thức**. Chúng đã ổn định nhiều năm, nhưng Steam có thể thay đổi. Nếu vậy chỉ cần sửa `lookup.ts`, phần còn lại của app vẫn chạy bình thường.
- Kết quả lấy theo **cửa hàng Mỹ** (`cc=US`). Game bị khoá vùng ở nơi khác có thể không hiện.

## 8. Ghi chú khi phát triển

- `pnpm dev` chạy song song `server` và `web`. Script ở thư mục gốc liệt kê rõ từng package (`--filter server --filter web`). Dùng `-r` (đệ quy) sẽ bao gồm cả package gốc, khiến script tự gọi lại chính nó mãi.
- Trình theo dõi file của server dùng **`node --watch --import tsx` có sẵn trong Node**. `tsx watch` bị treo trên Windows khi pnpm chạy nó song song.
- Nếu thấy `Port 3001 is already in use` thì một server cũ vẫn đang chạy. Tắt nó đi, hoặc chạy với `PORT` khác và sửa địa chỉ proxy trong `apps/web/vite.config.ts`.
- **Bấm để mở code:** khi chạy dev, giữ **Alt + Shift** (Option + Shift trên Mac) rồi bấm vào bất kỳ phần tử nào để mở đúng dòng code của nó trong editor. Đây là `code-inspector-plugin` trong `apps/web/vite.config.ts`; nó chỉ chạy khi dev và không có trong bản build production.
- Để xem dữ liệu: chạy `pnpm db:studio` hoặc mở `apps/server/data/backlog.db` bằng bất kỳ trình xem SQLite nào. Để sao lưu: copy file đó hoặc dùng **Settings → Export JSON**.

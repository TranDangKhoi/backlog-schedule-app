# Desktop app & security · Ứng dụng desktop & bảo mật

**[English](#english)** · **[Tiếng Việt](#tiếng-việt)**

---

<a id="english"></a>

# 🇬🇧 English

## 1. The short version

The "desktop app" is not a separate program. It is the same server and web app you run with `pnpm start`, plus:

- a **desktop shortcut** that starts the server for you, hidden in the background, and
- a **browser window in "app mode"**: a Chrome (or Edge) window with no tabs, no address bar and its own taskbar icon, so it looks and behaves like a normal app.

When you close the window, the server stops. Nothing new is installed: no Electron, no extra npm packages.

```mermaid
flowchart LR
    S["🖱️ Desktop shortcut"] --> L["desktop/launch.ps1<br/>(hidden PowerShell)"]
    L -- "1. build if needed" --> B["pnpm build<br/>→ apps/web/dist"]
    L -- "2. start" --> H["Node + Hono server<br/>127.0.0.1:3001"]
    L -- "3. open" --> W["Chrome --app window<br/>own profile"]
    W -- "/api/* and the UI" --> H
    H --> D[("SQLite<br/>backlog.db")]
    W -. "4. window closed" .-> L
    L -. "stop" .-> H
```

## 2. The files

| File                                                              | What it does                                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [`desktop/install-shortcut.ps1`](../desktop/install-shortcut.ps1) | Run once. Draws the icon and creates the desktop shortcut.                  |
| [`desktop/install-shortcut.cmd`](../desktop/install-shortcut.cmd) | Double-click wrapper for the script above (same as `pnpm desktop:install`). |
| [`desktop/launch.ps1`](../desktop/launch.ps1)                     | Runs every time you open the shortcut. Does steps 1–4 below.                |
| [`apps/server/src/index.ts`](../apps/server/src/index.ts)         | The server. Listens on `127.0.0.1` only and rejects non-local requests.     |

Files created outside the repo:

| Path                                               | What it is                               |
| -------------------------------------------------- | ---------------------------------------- |
| `Desktop\Backlog Scheduler.lnk`                    | The shortcut                             |
| `%LOCALAPPDATA%\BacklogScheduler\app.ico`          | The icon (🎮 on a violet square)         |
| `%LOCALAPPDATA%\BacklogScheduler\browser-profile\` | The app window's private browser profile |

## 3. Installing the shortcut

Pick whichever is handy (they all do the same thing):

- **Double-click** `desktop\install-shortcut.cmd` in File Explorer.
- **Terminal**, from the repo folder:

  ```powershell
  pnpm desktop:install
  ```

- **Plain PowerShell** (no pnpm needed):

  ```powershell
  powershell -ExecutionPolicy Bypass -File desktop\install-shortcut.ps1
  ```

`-ExecutionPolicy Bypass` lets this one script run without changing your system-wide PowerShell policy. On a new computer, run `pnpm install` once first.

The script:

1. **Draws the icon** with .NET's `System.Drawing`: a rounded violet gradient square with the 🎮 glyph in white, saved as a 256×256 `.ico`.
2. **Creates the shortcut**. It doesn't point to the script directly (Windows would open `.ps1` files in Notepad). It runs:

   ```
   powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "<repo>\desktop\launch.ps1"
   ```

   `-WindowStyle Hidden`, plus the shortcut set to "start minimized", keeps the console window from showing up.

Run it again any time: it overwrites the shortcut and icon. If you move the repo folder, run it again so the shortcut points to the new place.

## 4. What happens when you open the shortcut

### Step 1: build the web app, only when needed

The server serves the built UI from `apps/web/dist/`. The launcher compares the date of `dist/index.html` with every file in `apps/web/src`, `apps/web/index.html` and `packages/shared/src`. If `dist` is missing or any source file is newer, it runs `pnpm build`. Otherwise it skips the build, so normal launches are fast.

So if you edit the code, the next launch picks up the changes by itself. A build log goes to `apps/server/data/desktop-build.log`.

### Step 2: start the server, unless it is already running

The launcher first asks `http://127.0.0.1:3001/api/health`.

- **No answer**: it starts `node --env-file-if-exists=.env --import tsx src/index.ts` in `apps/server` (the same command as `pnpm start`) as a hidden process. It then checks `/api/health` every 0.3 s for up to 30 s. If the server dies or doesn't answer in time, you get an error box pointing to the log.
- **Already answers** (for example `pnpm dev` is running, or the app is already open): it reuses that server and remembers that **it did not start it**.

Server output goes to `apps/server/data/desktop-server.log` (and `.log.err`). That folder is git-ignored. Your IGDB keys in `apps/server/.env` are read the same way as with `pnpm start`.

### Step 3: open the app window

It looks for a browser in this order: **Chrome**, then **Edge**. With neither, it opens the app in your default browser as a normal tab.

The window is started with these flags:

| Flag                                           | Why                                                                                                                                                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--app=http://127.0.0.1:3001`                  | "App mode": no tabs, no address bar, its own taskbar entry.                                                                                                                                           |
| `--user-data-dir=…\browser-profile`            | A separate browser profile. It shares no cookies, logins, history or extensions with your normal browser. It also means this window runs as its own process, so the launcher can tell when it closes. |
| `--disable-extensions`                         | Extensions can read every page they run on. None run here.                                                                                                                                            |
| `--disable-sync`                               | Nothing is synced into or out of this profile.                                                                                                                                                        |
| `--disable-features=msImplicitSignin,…`        | Edge only: stops Edge from signing the profile into your Microsoft account by itself.                                                                                                                 |
| `--disable-background-mode`                    | Don't keep running in the tray after the window closes.                                                                                                                                               |
| `--no-first-run`, `--no-default-browser-check` | Skip welcome pages and "make me your default browser" prompts.                                                                                                                                        |

**Why Chrome comes first:** during testing, Edge signed the new profile into the Windows Microsoft account on its own and synced extensions, saved logins and cookies into it. Chrome never signs a fresh profile in. The extra flags are there to stop Edge doing the same, but the Edge fallback hasn't been tested with them.

Your settings (theme, daily budget…) and your games and schedules are all in the SQLite database, so the app window and any other browser show the same thing. The profile only keeps a local copy of the settings, so the theme shows before the server answers.

### Step 4: stop the server when the window closes

Only if **this** launch started the server (step 2):

1. Wait for the browser process to exit.
2. The browser runs several helper processes. The launcher keeps checking until no process using `browser-profile` is left.
3. Stop the server process.

If the server was already running (say, `pnpm dev`), the launcher leaves it alone.

Opening the shortcut twice is fine. The second launch sees the server is up, opens another window into the same browser profile, and exits. The first launch still waits until **all** windows are closed before stopping the server.

## 5. Security: what protects you

The app has no accounts or passwords, because it is meant for one person on one computer. So the protection is: **only this computer can talk to it.** There are three layers.

```mermaid
flowchart TB
    subgraph Blocked
      LAN["📱 Other device on your Wi-Fi"]
      EVIL["🌐 A website open in your browser"]
    end
    LAN -- "❌ connection refused<br/>(layer 1: loopback only)" --> H
    EVIL -- "❌ 403<br/>(layer 2: Host check, layer 3: Origin check)" --> H
    APP["🎮 App window"] -- "✅" --> H["Server 127.0.0.1:3001"]
```

### Layer 1: listen on `127.0.0.1` only

```ts
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' })
```

Before, the server had no `hostname`, and Node then listens on **every** network interface. Anyone on the same Wi-Fi could open `http://<your-ip>:3001`, read your data, or call `/api/backup/import`, which **replaces all your data**.

`127.0.0.1` is the "loopback" address: traffic to it never leaves your PC. Other machines can't connect at all, firewall or not. Tested: requests to the LAN IP are refused, and `netstat` shows `127.0.0.1:3001 LISTENING`.

### Layer 2: Host check (stops DNS rebinding)

Layer 1 doesn't stop **your own browser** from being used against you. In a "DNS rebinding" attack, a website such as `evil.example` makes its domain point to `127.0.0.1` after the page loads. Its JavaScript can then fetch `http://evil.example:3001/api/games`, and the browser thinks it is talking to the same site, so it lets the page read the answer.

The giveaway is the `Host` header: in that request it says `evil.example`. The server only accepts `localhost`, `127.0.0.1` or `[::1]` and returns **403** for anything else.

### Layer 3: Origin check (stops cross-site requests)

Any website can make your browser **send** a request to `http://127.0.0.1:3001`, even if it can't read the answer. A write such as "delete game 5" would do damage on its own.

Browsers add an `Origin` header naming the site that sent the request. If an `Origin` is present and isn't local, the server returns **403**. The app's own requests come from `http://127.0.0.1:3001` (or `http://localhost:5173` in dev), so they pass.

Both checks are a small middleware at the top of [`apps/server/src/index.ts`](../apps/server/src/index.ts), so they cover every route.

### What was tested

| Request                                                           | Result                              |
| ----------------------------------------------------------------- | ----------------------------------- |
| `http://127.0.0.1:3001/api/health`                                | ✅ 200                              |
| `http://localhost:3001/api/health`                                | ✅ 200                              |
| From the LAN IP                                                   | ❌ connection refused               |
| `Host: evil.example.com`                                          | ❌ 403                              |
| `POST /api/backup/import` with `Origin: https://evil.example.com` | ❌ 403                              |
| App window profile after launch                                   | no extensions, no account signed in |

### What the server still talks to

Only fixed services, all over HTTPS: the Steam store API, SteamSpy and IGDB/Twitch for lookups, and the Steam Web API (`api.steampowered.com`) for **Import from Steam** when `STEAM_API_KEY` is set. Their addresses are hard-coded, so a request can't make the server fetch some other URL.

### Rules for keeping it safe

- **Don't change `hostname` to `0.0.0.0`** or forward port 3001 on your router. With no login, the network would get full access to your data.
- Don't add a domain to the allowed Host list unless it resolves to your own machine.
- `apps/server/.env` holds your secrets (the Twitch/IGDB secret and `STEAM_API_KEY`) and is git-ignored. Keep it that way. The Steam key is tied to your Steam account: never paste it anywhere else, and if it leaks, revoke it at https://steamcommunity.com/dev/apikey and make a new one.

## 6. Dev mode still works

`pnpm dev` is unchanged. The one difference: Vite's proxy now targets `http://127.0.0.1:3001` instead of `localhost:3001`. Node may resolve `localhost` to the IPv6 address `::1`, and the server isn't listening there anymore.

## 7. Troubleshooting

| Problem                                     | Fix                                                                                                             |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| "The server did not start"                  | Read `apps/server/data/desktop-server.log.err`. Often port 3001 is taken by something else.                     |
| "Building the app failed"                   | Read `apps/server/data/desktop-build.log`, or run `pnpm build` yourself.                                        |
| "Node.js was not found"                     | Install Node 22.9+ and make sure `node` works in a new terminal.                                                |
| Shortcut does nothing after moving the repo | Run `install-shortcut.ps1` again.                                                                               |
| Server keeps running after closing          | Something still uses the app profile. Check Task Manager for `chrome.exe`, or end `node.exe`.                   |
| Want a clean app window again               | Close it, then delete `%LOCALAPPDATA%\BacklogScheduler\browser-profile`. Your data is safe: it lives in SQLite. |

To remove the app: delete the desktop shortcut and the `%LOCALAPPDATA%\BacklogScheduler` folder.

---

<a id="tiếng-việt"></a>

# 🇻🇳 Tiếng Việt

## 1. Tóm tắt

"Ứng dụng desktop" không phải là một chương trình riêng. Nó chính là server và web app bạn chạy bằng `pnpm start`, cộng thêm:

- một **shortcut trên desktop** tự khởi động server, chạy ẩn trong nền, và
- một **cửa sổ trình duyệt ở "app mode"**: cửa sổ Chrome (hoặc Edge) không có tab, không có thanh địa chỉ, có biểu tượng riêng trên taskbar, nên trông và hoạt động như một ứng dụng bình thường.

Khi bạn đóng cửa sổ, server cũng dừng theo. Không cài thêm gì: không Electron, không thêm package npm nào.

```mermaid
flowchart LR
    S["🖱️ Shortcut trên desktop"] --> L["desktop/launch.ps1<br/>(PowerShell chạy ẩn)"]
    L -- "1. build nếu cần" --> B["pnpm build<br/>→ apps/web/dist"]
    L -- "2. khởi động" --> H["Server Node + Hono<br/>127.0.0.1:3001"]
    L -- "3. mở" --> W["Cửa sổ Chrome --app<br/>profile riêng"]
    W -- "/api/* và giao diện" --> H
    H --> D[("SQLite<br/>backlog.db")]
    W -. "4. đóng cửa sổ" .-> L
    L -. "dừng" .-> H
```

## 2. Các file

| File                                                              | Chức năng                                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [`desktop/install-shortcut.ps1`](../desktop/install-shortcut.ps1) | Chạy một lần. Vẽ icon và tạo shortcut trên desktop.                             |
| [`desktop/install-shortcut.cmd`](../desktop/install-shortcut.cmd) | Bấm đúp để chạy script trên (giống `pnpm desktop:install`).                     |
| [`desktop/launch.ps1`](../desktop/launch.ps1)                     | Chạy mỗi lần bạn mở shortcut. Làm các bước 1–4 bên dưới.                        |
| [`apps/server/src/index.ts`](../apps/server/src/index.ts)         | Server. Chỉ lắng nghe trên `127.0.0.1` và từ chối request không đến từ máy này. |

Các file được tạo bên ngoài repo:

| Đường dẫn                                          | Là gì                                    |
| -------------------------------------------------- | ---------------------------------------- |
| `Desktop\Backlog Scheduler.lnk`                    | Shortcut                                 |
| `%LOCALAPPDATA%\BacklogScheduler\app.ico`          | Icon (🎮 trên nền tím)                   |
| `%LOCALAPPDATA%\BacklogScheduler\browser-profile\` | Profile trình duyệt riêng của cửa sổ app |

## 3. Cài shortcut

Chọn cách nào tiện (cả ba đều làm cùng một việc):

- **Bấm đúp** vào `desktop\install-shortcut.cmd` trong File Explorer.
- **Terminal**, trong thư mục repo:

  ```powershell
  pnpm desktop:install
  ```

- **PowerShell thuần** (không cần pnpm):

  ```powershell
  powershell -ExecutionPolicy Bypass -File desktop\install-shortcut.ps1
  ```

`-ExecutionPolicy Bypass` cho phép riêng script này chạy mà không đổi chính sách PowerShell của cả hệ thống. Trên máy mới, chạy `pnpm install` một lần trước.

Script này:

1. **Vẽ icon** bằng `System.Drawing` của .NET: hình vuông bo góc màu tím gradient với ký tự 🎮 màu trắng, lưu thành file `.ico` 256×256.
2. **Tạo shortcut**. Shortcut không trỏ thẳng vào script (Windows sẽ mở file `.ps1` bằng Notepad). Nó chạy:

   ```
   powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "<repo>\desktop\launch.ps1"
   ```

   `-WindowStyle Hidden`, cùng với việc đặt shortcut ở chế độ "start minimized", giúp cửa sổ console không hiện ra.

Có thể chạy lại bất cứ lúc nào: nó sẽ ghi đè shortcut và icon. Nếu bạn chuyển thư mục repo đi chỗ khác, hãy chạy lại để shortcut trỏ đúng chỗ mới.

## 4. Chuyện gì xảy ra khi bạn mở shortcut

### Bước 1: build web app, chỉ khi cần

Server phục vụ giao diện đã build từ `apps/web/dist/`. Launcher so sánh thời gian của `dist/index.html` với mọi file trong `apps/web/src`, `apps/web/index.html` và `packages/shared/src`. Nếu chưa có `dist` hoặc có file nguồn mới hơn, nó chạy `pnpm build`. Nếu không thì bỏ qua, nên các lần mở bình thường đều nhanh.

Vậy nên nếu bạn sửa code, lần mở tiếp theo sẽ tự cập nhật. Log build nằm ở `apps/server/data/desktop-build.log`.

### Bước 2: khởi động server, trừ khi nó đã chạy sẵn

Đầu tiên launcher gọi `http://127.0.0.1:3001/api/health`.

- **Không có phản hồi**: nó chạy `node --env-file-if-exists=.env --import tsx src/index.ts` trong `apps/server` (giống lệnh `pnpm start`) dưới dạng process ẩn. Sau đó cứ 0,3 giây kiểm tra `/api/health` một lần, tối đa 30 giây. Nếu server bị tắt hoặc không phản hồi kịp, bạn sẽ thấy một hộp thoại báo lỗi kèm đường dẫn tới log.
- **Đã có phản hồi** (ví dụ đang chạy `pnpm dev`, hoặc app đã mở sẵn): nó dùng lại server đó và ghi nhớ rằng **nó không phải là bên khởi động server**.

Output của server nằm ở `apps/server/data/desktop-server.log` (và `.log.err`). Thư mục này đã được git-ignore. Key IGDB trong `apps/server/.env` được đọc giống như khi chạy `pnpm start`.

### Bước 3: mở cửa sổ app

Nó tìm trình duyệt theo thứ tự: **Chrome**, rồi **Edge**. Nếu không có cái nào, nó mở app trong trình duyệt mặc định như một tab bình thường.

Cửa sổ được mở với các cờ sau:

| Cờ                                             | Lý do                                                                                                                                                                                                          |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--app=http://127.0.0.1:3001`                  | "App mode": không tab, không thanh địa chỉ, có mục riêng trên taskbar.                                                                                                                                         |
| `--user-data-dir=…\browser-profile`            | Profile trình duyệt riêng. Không dùng chung cookie, đăng nhập, lịch sử hay extension với trình duyệt bình thường của bạn. Nhờ vậy cửa sổ này cũng chạy thành process riêng, nên launcher biết khi nào nó đóng. |
| `--disable-extensions`                         | Extension đọc được mọi trang mà nó chạy trên đó. Ở đây không có extension nào chạy.                                                                                                                            |
| `--disable-sync`                               | Không đồng bộ gì vào hay ra khỏi profile này.                                                                                                                                                                  |
| `--disable-features=msImplicitSignin,…`        | Chỉ cho Edge: ngăn Edge tự đăng nhập profile vào tài khoản Microsoft của bạn.                                                                                                                                  |
| `--disable-background-mode`                    | Không chạy ngầm dưới khay hệ thống sau khi đóng cửa sổ.                                                                                                                                                        |
| `--no-first-run`, `--no-default-browser-check` | Bỏ qua trang chào mừng và lời nhắc "đặt làm trình duyệt mặc định".                                                                                                                                             |

**Vì sao ưu tiên Chrome:** khi thử nghiệm, Edge tự đăng nhập profile mới vào tài khoản Microsoft của Windows và đồng bộ extension, mật khẩu đã lưu và cookie vào đó. Chrome không bao giờ tự đăng nhập profile mới. Các cờ bổ sung là để chặn Edge làm vậy, nhưng đường dự phòng bằng Edge chưa được thử với các cờ này.

Cài đặt (theme, giờ chơi mỗi ngày…) cùng game và lịch chơi của bạn đều nằm trong database SQLite, nên cửa sổ app và mọi trình duyệt khác đều thấy giống nhau. Profile chỉ giữ một bản sao cài đặt trên máy, để theme hiện ngay trước khi server trả lời.

### Bước 4: dừng server khi đóng cửa sổ

Chỉ khi **chính lần mở này** đã khởi động server (bước 2):

1. Chờ process trình duyệt thoát.
2. Trình duyệt chạy nhiều process phụ. Launcher tiếp tục kiểm tra cho đến khi không còn process nào dùng `browser-profile`.
3. Dừng process server.

Nếu server đã chạy từ trước (ví dụ `pnpm dev`), launcher không động vào nó.

Mở shortcut hai lần cũng không sao. Lần mở thứ hai thấy server đang chạy, mở thêm một cửa sổ trong cùng profile trình duyệt rồi thoát. Lần mở đầu tiên vẫn chờ đến khi **tất cả** cửa sổ đóng rồi mới dừng server.

## 5. Bảo mật: điều gì bảo vệ bạn

App không có tài khoản hay mật khẩu, vì nó dành cho một người trên một máy. Nên cách bảo vệ là: **chỉ máy này mới nói chuyện được với nó.** Có ba lớp bảo vệ.

```mermaid
flowchart TB
    subgraph "Bị chặn"
      LAN["📱 Thiết bị khác cùng Wi-Fi"]
      EVIL["🌐 Một trang web đang mở trong trình duyệt"]
    end
    LAN -- "❌ từ chối kết nối<br/>(lớp 1: chỉ loopback)" --> H
    EVIL -- "❌ 403<br/>(lớp 2: kiểm tra Host, lớp 3: kiểm tra Origin)" --> H
    APP["🎮 Cửa sổ app"] -- "✅" --> H["Server 127.0.0.1:3001"]
```

### Lớp 1: chỉ lắng nghe trên `127.0.0.1`

```ts
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' })
```

Trước đây server không đặt `hostname`, và khi đó Node lắng nghe trên **mọi** card mạng. Bất kỳ ai cùng Wi-Fi đều có thể mở `http://<ip-của-bạn>:3001`, đọc dữ liệu của bạn, hoặc gọi `/api/backup/import`, thứ sẽ **thay thế toàn bộ dữ liệu của bạn**.

`127.0.0.1` là địa chỉ "loopback": dữ liệu gửi tới đó không bao giờ rời khỏi máy bạn. Máy khác hoàn toàn không kết nối được, dù có tường lửa hay không. Đã kiểm tra: request tới IP mạng LAN bị từ chối, và `netstat` hiện `127.0.0.1:3001 LISTENING`.

### Lớp 2: kiểm tra Host (chặn DNS rebinding)

Lớp 1 không ngăn được việc **chính trình duyệt của bạn** bị lợi dụng. Trong kiểu tấn công "DNS rebinding", một trang web như `evil.example` đổi tên miền của nó sang trỏ về `127.0.0.1` sau khi trang đã tải xong. JavaScript của nó khi đó có thể gọi `http://evil.example:3001/api/games`, và trình duyệt tưởng vẫn đang nói chuyện với cùng một trang, nên cho phép trang đọc kết quả.

Dấu hiệu nhận biết là header `Host`: trong request đó nó ghi `evil.example`. Server chỉ chấp nhận `localhost`, `127.0.0.1` hoặc `[::1]`, còn lại trả về **403**.

### Lớp 3: kiểm tra Origin (chặn request từ trang khác)

Bất kỳ trang web nào cũng có thể khiến trình duyệt của bạn **gửi** request tới `http://127.0.0.1:3001`, kể cả khi nó không đọc được kết quả. Một lệnh ghi như "xoá game số 5" thì tự nó đã gây hại.

Trình duyệt tự thêm header `Origin` ghi tên trang đã gửi request. Nếu có `Origin` mà không phải địa chỉ của máy này, server trả về **403**. Request của chính app đến từ `http://127.0.0.1:3001` (hoặc `http://localhost:5173` khi dev), nên đều qua được.

Cả hai lớp kiểm tra là một middleware nhỏ ở đầu [`apps/server/src/index.ts`](../apps/server/src/index.ts), nên áp dụng cho mọi route.

### Những gì đã được kiểm tra

| Request                                                          | Kết quả                                    |
| ---------------------------------------------------------------- | ------------------------------------------ |
| `http://127.0.0.1:3001/api/health`                               | ✅ 200                                     |
| `http://localhost:3001/api/health`                               | ✅ 200                                     |
| Từ IP mạng LAN                                                   | ❌ từ chối kết nối                         |
| `Host: evil.example.com`                                         | ❌ 403                                     |
| `POST /api/backup/import` với `Origin: https://evil.example.com` | ❌ 403                                     |
| Profile của cửa sổ app sau khi mở                                | không extension, không đăng nhập tài khoản |

### Server vẫn kết nối ra những đâu

Chỉ các dịch vụ cố định, đều qua HTTPS: Steam store API, SteamSpy và IGDB/Twitch để tra cứu, và Steam Web API (`api.steampowered.com`) cho **Import from Steam** khi đã đặt `STEAM_API_KEY`. Địa chỉ được ghi cứng trong code, nên không request nào có thể khiến server tải một URL khác.

### Quy tắc để giữ an toàn

- **Đừng đổi `hostname` thành `0.0.0.0`** hay mở (forward) cổng 3001 trên router. Vì không có đăng nhập, cả mạng sẽ có toàn quyền với dữ liệu của bạn.
- Đừng thêm tên miền vào danh sách Host được phép, trừ khi nó trỏ về chính máy bạn.
- `apps/server/.env` chứa các secret (secret Twitch/IGDB và `STEAM_API_KEY`) và đã được git-ignore. Hãy giữ nguyên như vậy. Key Steam gắn với tài khoản Steam của bạn: đừng dán nó ở nơi khác, và nếu bị lộ, hãy thu hồi ở https://steamcommunity.com/dev/apikey rồi tạo key mới.

## 6. Chế độ dev vẫn hoạt động

`pnpm dev` không đổi. Khác biệt duy nhất: proxy của Vite giờ trỏ tới `http://127.0.0.1:3001` thay vì `localhost:3001`. Node có thể phân giải `localhost` thành địa chỉ IPv6 `::1`, mà server không còn lắng nghe ở đó nữa.

## 7. Xử lý sự cố

| Vấn đề                                    | Cách xử lý                                                                                                            |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| "The server did not start"                | Đọc `apps/server/data/desktop-server.log.err`. Thường là cổng 3001 đang bị chương trình khác chiếm.                   |
| "Building the app failed"                 | Đọc `apps/server/data/desktop-build.log`, hoặc tự chạy `pnpm build`.                                                  |
| "Node.js was not found"                   | Cài Node 22.9+ và đảm bảo lệnh `node` chạy được trong terminal mới.                                                   |
| Shortcut không làm gì sau khi chuyển repo | Chạy lại `install-shortcut.ps1`.                                                                                      |
| Server vẫn chạy sau khi đóng cửa sổ       | Vẫn còn thứ gì đó dùng profile của app. Kiểm tra `chrome.exe` trong Task Manager, hoặc tắt `node.exe`.                |
| Muốn cửa sổ app sạch lại từ đầu           | Đóng nó, rồi xoá `%LOCALAPPDATA%\BacklogScheduler\browser-profile`. Dữ liệu của bạn vẫn an toàn: nó nằm trong SQLite. |

Để gỡ app: xoá shortcut trên desktop và thư mục `%LOCALAPPDATA%\BacklogScheduler`.

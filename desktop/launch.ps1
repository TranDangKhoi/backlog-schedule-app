# Opens Backlog Scheduler as a desktop app window.
# 1. Builds the web app if it is missing or older than the source code.
# 2. Starts the local server in the background (only reachable from this PC: 127.0.0.1).
# 3. Opens the app in its own Edge/Chrome window (no tabs or address bar).
# 4. Stops the server when you close that window.
# Run it from the desktop shortcut that install-shortcut.ps1 creates.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$server = Join-Path $root 'apps\server'
$web = Join-Path $root 'apps\web'
$port = 3001
$url = "http://127.0.0.1:$port"
$dataDir = Join-Path $server 'data'
$logFile = Join-Path $dataDir 'desktop-server.log'

function Show-Error($message) {
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show($message, 'Backlog Scheduler', 'OK', 'Error') | Out-Null
  exit 1
}

function Test-Server {
  try {
    $r = Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 2
    return $r.ok -eq $true
  } catch { return $false }
}

New-Item -ItemType Directory -Force $dataDir | Out-Null

# --- 1. Build the web app when needed ---------------------------------------
$builtIndex = Join-Path $web 'dist\index.html'
$needsBuild = -not (Test-Path $builtIndex)
if (-not $needsBuild) {
  $builtAt = (Get-Item $builtIndex).LastWriteTime
  $sources = @(
    (Join-Path $web 'src'), (Join-Path $web 'index.html'), (Join-Path $root 'packages\shared\src')
  )
  $newer = Get-ChildItem -Path $sources -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -gt $builtAt } | Select-Object -First 1
  $needsBuild = $null -ne $newer
}
if ($needsBuild) {
  Push-Location $root
  try {
    & pnpm build *> (Join-Path $dataDir 'desktop-build.log')
    if ($LASTEXITCODE -ne 0) { Show-Error "Building the app failed. See $dataDir\desktop-build.log" }
  } finally { Pop-Location }
}

# --- 2. Start the server unless it is already running -----------------------
$serverProcess = $null
if (-not (Test-Server)) {
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { Show-Error 'Node.js was not found. Install Node 22.9+ and try again.' }
  $serverProcess = Start-Process -FilePath $node -WorkingDirectory $server -WindowStyle Hidden -PassThru `
    -ArgumentList '--env-file-if-exists=.env', '--import', 'tsx', 'src/index.ts' `
    -RedirectStandardOutput $logFile -RedirectStandardError "$logFile.err"
  $deadline = (Get-Date).AddSeconds(30)
  while (-not (Test-Server)) {
    if ($serverProcess.HasExited -or (Get-Date) -gt $deadline) {
      if (-not $serverProcess.HasExited) { Stop-Process -Id $serverProcess.Id -Force }
      Show-Error "The server did not start. See $logFile.err"
    }
    Start-Sleep -Milliseconds 300
  }
}

# --- 3. Open the app window -------------------------------------------------
# Chrome first: Edge signs new profiles into your Microsoft account by itself (which would also
# sync your extensions and logins into this app window). The flags below block that for both.
$browsers = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$browser = $browsers | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) {
  Start-Process $url  # Fallback: the default browser, as a normal tab.
  exit 0
}

# A separate browser profile just for this app: it keeps its window independent from your
# normal browser (so we can tell when it closes) and shares no cookies or extensions with it.
# No extensions, no account sign-in or sync: nothing else gets to read the app's page.
$profileDir = Join-Path $env:LOCALAPPDATA 'BacklogScheduler\browser-profile'
$window = Start-Process -FilePath $browser -PassThru -ArgumentList @(
  "--app=$url", "--user-data-dir=`"$profileDir`"", '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-sync', '--disable-background-mode',
  '--disable-features=msImplicitSignin,msEdgeOnboarding', '--window-size=1400,900'
)

# --- 4. Stop the server once the window is closed ---------------------------
# Only when this launch started it (not when `pnpm dev` or another launch already had it running).
if ($serverProcess) {
  $window.WaitForExit()
  # The browser may hand off to child processes; wait until none use our profile.
  $profileArg = [regex]::Escape($profileDir)
  while (Get-CimInstance Win32_Process -Filter "Name='$(Split-Path -Leaf $browser)'" |
      Where-Object { $_.CommandLine -match $profileArg }) {
    Start-Sleep -Seconds 1
  }
  Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue
}

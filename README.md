# 🍅 Promodoro

**Focus at your own pace.** A cozy, local-first focus timer for **Windows (desktop .exe)**, **Android (.apk)** and the **web**, an installable app (PWA) for **iPhone, iPad**, Mac, ChromeOS, Linux and every modern browser, with an angelic tomato named Pomo.

> Your progress counts, even when your day isn't perfect.

Promodoro is the focus timer for people who want structure without pressure. It bends to how you actually work: it keeps counting when you're in the flow, recovers the time you forgot to track, and keeps an honest, judgment-free history that never leaves your device.

---

## What makes it different

| | |
|---|---|
| **Gentle Flow** | The timer chimes at zero and keeps counting, so flow time is never lost. It's recorded as `25:00 planned + 07:12 overtime`. |
| **Never lose worked time** | The **"I started 10 / 20 / 30 min ago"** chips (and *"…when my last session ended"*) backdate a start in one tap. **Turn the clock forward** adds time worked before you hit start. On the timeline, **drag across a dashed "unlogged" gap** to claim it. |
| **Honest labels** | Every minute is tagged *timed*, *adjusted*, *added by hand* or *imported*. Charts can filter by tag, so a 300 h import doesn't skew your daily average. Labels describe what happened and never judge. |
| **Memory joggers** | Gaps show hints like *"You opened Promodoro at 2:58"*, taken from the append-only event log. |
| **Truthful while asleep** | Timers are computed from timestamps and never "ticked". A countdown that finished while your phone slept is recorded at the exact second it ended, and Pomo gently says so instead of blaring. |
| **No streaks, ever** | A **Sticker Book** celebrates coming back after time away, resting, finishing early, and recovering time. Nothing can be "broken". |
| **Study with friends (opt-in)** | Off and invisible until you turn it on. Then: small private **study circles** (up to 12 people, invite code only) that show the week's combined focus first, who's studying now, and quiet focus rooms, with each person's *timed* and *recovered* minutes kept apart. Each person picks a preset avatar (Pomo in any outfit, or an emoji), tapping someone shows their week day by day, and the circle's week can be shared as a notebook page. Ranking is a per-person view option, there are no streaks, minimums or pokes, and the weekly numbers reset. Entries are end-to-end encrypted and the server keeps no history. **Week cards** do the same over a group chat with no server at all. Design: [docs/study-with-friends.md](docs/study-with-friends.md). |
| **Share my page** | Turn any day into a handwritten notebook-page PNG to post. It includes a small *"made with Promodoro"* footer, which works as word-of-mouth without a server. |
| **Desktop superpowers** | Tray icon with a live timer, close-to-tray, global **Ctrl+Alt+P**, a **sticky-note mode** (tiny always-on-top window), and Rust-side alarms that ring even when the window is hidden. |
| **Android done right** | Exact alarms through AlarmManager, a notification channel per alarm sound (WAVs rendered from the same synth), a quiet ongoing "running timer" notification with Pause/Done actions, and haptics. |
| **On the web, too** | The same app installs from the browser (iPhone and iPad: Share → Add to Home Screen). It works offline, rings through notifications even when it's closed (Web Push), backs up to a folder you pick (Chrome/Edge on a computer) or to browser storage, and shares exports through the phone's share sheet. |
| **Your data, your device** | No account needed and no database to host. Data lives in IndexedDB inside the app, with **automatic backups to a folder you own**, JSON/CSV export/import, and CSV import from Forest, Flow or spreadsheets with duplicate detection. The only network calls are an anonymous once-a-day user count (random id, platform, version; off switch in Settings), a once-a-day look at GitHub for a newer release (official builds, off switch in About), the opt-in survey, optional encrypted device sync, and opt-in encrypted study circles. |
| **Sync your devices** | Set up once, then tap **Sync now**. Pick a **pairing code** (end-to-end encrypted through a tiny relay), a **cloud folder** (it finds your Dropbox, OneDrive, Google Drive or iCloud and makes the folder for you: no server at all) or a plain **file**. New sessions, edits and deletes merge both ways. |
| **Free core, cosmetic extras** | Timer, history, recovery, export and dark mode are free forever. Supporter keys (verified **offline** with Ed25519) unlock extra notebook themes and Pomo outfits. |

---

## Tech stack

- **React 18 + TypeScript + Vite**, **Tailwind CSS** with `@promodoro` design tokens as CSS variables (theme-swappable), and **lucide-react** icons
- **Dexie.js** (IndexedDB): an append-only event log plus projections
- **Web Audio**: procedural alarm sounds and ambient beds, with no sample files (`src/audio/synth.ts`)
- **Tauri 2** (Rust) for the desktop `.exe`
- **Capacitor 8** for the Android `.apk`
- **vite-plugin-pwa** (Workbox) for the installable web app: offline precache, notification actions and Web Push in `src/sw.ts`
- Fonts (**Fredoka**, **Nunito**, **Caveat**) bundled via Fontsource, so the app works fully offline

## Project layout

```
src/
  engine/        Pure, platform-free TypeScript (fully unit-tested)
    types.ts       Domain + event types
    timer.ts       Event-sourced timer: fold, snapshot, crossing time, due events, session projection
    cycle.ts       Presets, rounds, suggested break (work ÷ ratio)
    timeline.ts    Lanes, gaps, memory anchors
    stats.ts csv.ts time.ts
  db/            Dexie schema, event store (atomic append + projections), settings, backup/import
  hooks/
    usePromodoroEngine.ts   Runtime: settle loop, auto-advance, clock guard, native alarm sync
  audio/         Synth (shared with the Android WAV renderer), alarm queue, ambient
  platform/      Native bridges: desktop.ts (Tauri), android.ts (Capacitor), web.ts (PWA: webFiles, webPush, webStore, webSw)
  sw.ts          The web app's service worker (precache, push wake-ups, notification taps)
  features/      Auto-backup, stickers, license, toasts, navigation
  components/    PromodoroCard, Pomo (SVG), sheets, timeline pieces, share page
  screens/       Focus, Timeline, Stats, Stickers, Settings
src-tauri/       Rust shell: alarms.rs (scheduler), files.rs (atomic writes/backups), lib.rs (tray, mini mode, shortcut)
android/         Capacitor Android project (manifest, icons, res/raw alarm WAVs, signing config)
scripts/         render-sounds.ts, android-icons.py, license.mjs
tests/           Vitest: engine, CSV, timeline, DB projections, backups
```

### Database (IndexedDB via Dexie)

| Table | Key / indexes | Purpose |
|---|---|---|
| `events` | `++id, ts, type, timerId` | Append-only log of every action (start, pause, nudge, backfill, overtime, alarm, done, app open/resume, imports…). Never updated or deleted. |
| `timers` | `id, status` | Live projection of running/paused timers (rebuildable from `events`) |
| `sessions` | `id, start, end, day, phase, source, boardId, importKey, timerId` | Finished sessions: planned / actual / timed / recovered / paused / overtime kept separately, plus `source` |
| `daily` | `day` | Pre-computed per-day summaries for fast month/year views |
| `presets`, `boards`, `tasks`, `stickers`, `settings` | | Configuration and the light task layer |

Every write goes through `append()` in one transaction. If anything ever looks wrong, **Settings → Advanced → Rebuild from log** regenerates the sessions from the log.

---

## Develop

```bash
npm install
npm run dev            # the app in a browser at http://localhost:1420 (hot reload; no service worker)
npm test               # unit tests
npm run typecheck
```

In the dev browser console, `await promodoroSeed()` fills the app with three weeks of demo history.

## Build and host the web app (PWA)

```bash
npm run build          # → dist/: a static site (index.html, assets, manifest.webmanifest, sw.js, icons)
npm run preview        # serve dist/ at http://localhost:4174 with the service worker, to try installing it
```

`dist/` is plain static files with relative paths, so any HTTPS static host works at any path: GitHub Pages,
Cloudflare Pages, Netlify, Vercel, S3. HTTPS is required (service workers, notifications and installing
all need it; `localhost` is the exception for testing).

- **GitHub Pages:** `.github/workflows/pages.yml` publishes on every `v*` tag (or by hand from the Actions tab).
  Turn it on once in Settings → Pages → Source: **GitHub Actions**.
- **Server features** (pairing-code sync, study circles, the user count, the survey and background alarms) need the Worker in
  `worker/`. Official upstream builds use it automatically; elsewhere build with `VITE_API_URL=<your worker>`
  (on GitHub, set a repository variable `VITE_API_URL`). Background alarms also need the Worker's VAPID keys,
  see [worker/README.md](worker/README.md).
- To regenerate the web icons from `assets/`: `npm run icons:web`.

### What the web app does differently

| | Android app | Web app |
|---|---|---|
| Alarms when closed / screen off | AlarmManager + notification channels | Web Push: the Worker sends an empty push at the alarm time and the service worker shows the notification (iOS 16.4+ needs the app on the Home Screen). Without the Worker, alarms ring while the app is open or in a background tab. |
| Running-timer notification | Ticking notification with buttons | The tab / window title shows the timer. Alarm notifications keep their **Take a break** and **Done** buttons where the platform supports them (not on iOS). |
| Backups | `Documents/Promodoro` | A folder you pick (Chrome, Edge, Opera on a computer), otherwise the browser's private storage with a **Save a copy** button. |
| Cloud-folder sync | `Documents/Promodoro` | Where the browser can pick a folder; otherwise use a pairing code or a file. |
| Export / share image | Share sheet | Share sheet on phones (Save to Files, AirDrop, Drive…), a download on computers |
| Updates | GitHub release check | Automatic: the service worker downloads the new version and offers **Update now**. |
| Vibration | Haptics | Android browsers only (iPhone and computers don't vibrate for web apps). |

On iPhone and iPad, sounds played inside the app follow the ring/silent switch, and data in a Home Screen app is
kept for good (Safari may clear a plain website's storage after weeks without a visit), so the app nudges iOS
users to add it to the Home Screen.

## Build the Windows .exe (Tauri)

Prerequisites (on Windows): [Rust](https://rustup.rs), Node 22, and the *Desktop development with C++* workload from Visual Studio Build Tools. WebView2 ships with Windows 10/11.

```bash
npm install
npm run desktop:dev        # run the desktop app with hot reload
npm run desktop:build      # = tauri build
```

Outputs:
- `src-tauri/target/release/bundle/nsis/Promodoro_<ver>_x64-setup.exe` (installer, per-user, no admin rights needed)
- `src-tauri/target/release/bundle/msi/Promodoro_<ver>_x64_en-US.msi`
- `src-tauri/target/release/promodoro.exe` (portable; runs directly)

To regenerate icons after changing the art: `npx tauri icon assets/icon-1024.png -o src-tauri/icons`.

## Build the Android .apk (Capacitor)

Prerequisites: Android Studio (or the command-line SDK), JDK 21, Node 22.

```bash
npm install
npm run android:sync       # build web assets + copy into android/
cd android
./gradlew assembleDebug    # → app/build/outputs/apk/debug/app-debug.apk (sideload this)
```

### Signed release APK

```bash
keytool -genkey -v -keystore promodoro.jks -alias promodoro -keyalg RSA -keysize 2048 -validity 10000
```

Create `android/keystore.properties` (git-ignored):

```properties
storeFile=/absolute/path/to/promodoro.jks
storePassword=…
keyAlias=promodoro
keyPassword=…
```

Then run `cd android && ./gradlew assembleRelease`, which produces `app/build/outputs/apk/release/app-release.apk`.

> **Keep the keystore safe and backed up.** Android only installs updates signed with the same key.

Other helpers: `npm run sounds` re-renders the alarm WAVs into `res/raw`, and `python3 scripts/android-icons.py` regenerates launcher icons and splash screens.

## CI: download builds without a local toolchain

`.github/workflows/build.yml` runs the tests, then builds:
- **promodoro-windows**: the setup `.exe`, `.msi` and portable `.exe`
- **promodoro-android**: the `.apk`. It's release-signed if these repository secrets are set: `ANDROID_KEYSTORE_BASE64` (`base64 -w0 promodoro.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Otherwise it's a debug-signed APK.

Push a tag such as `v0.1.0` to attach both builds to a GitHub Release.

---

## Your data: zero hosting, user-owned

There is **no server and no database to host**, so it costs nothing to run. Each install keeps its own data in the app's private IndexedDB.

- **Automatic backups** (Settings → Your data):
  - **Desktop**: a dated `promodoro-backup-YYYY-MM-DD.json` goes into any folder you pick, and the newest N are kept. Pick a folder inside Dropbox, OneDrive or Google Drive and the user's own cloud keeps an off-device copy for free.
  - **Android**: backups go to `Documents/Promodoro`, which **survives uninstalling the app**. Google Drive, Syncthing or FolderSync can copy it elsewhere.
  - **Web app**: into a folder you pick where the browser allows it (Chrome, Edge, Opera on a computer); elsewhere into the browser's private storage, with **Save a copy** to keep one in Files, iCloud Drive or Google Drive.
- **Restore** any backup on any device, either merged into the existing data or replacing it.
- **Uninstalling the Android app deletes its internal data**, and only backups survive. The app says this plainly and turning on auto-backup earns a sticker.
- Timers that are running don't move between devices; finished sessions, subjects, notes, tasks, presets, stickers and your look-and-feel settings do (see Settings → Sync your devices).

## Welcome notebook & opt-in survey

On first launch Pomo walks through a short welcome notebook: your name (kept on the device, only Pomo uses it), **what you'll use Promodoro for** (this picks your starting subjects), **where you heard about it**, a starting rhythm with a live Gentle Flow demo, and then a quick tour of the Focus screen. People who already have sessions see a shorter version. All of it can be skipped, and Settings → **You & Pomo** lets people retake it.

Sharing the two survey answers is **opt-in, off by default, and anonymous**. The app sends only those answers plus a random install id, the platform and the app version, and shows the exact JSON before anyone opts in. It never sends the name, sessions, notes or subjects. Turning sharing off asks the endpoint to delete the row. Failed sends retry on the next launch.

To collect answers (and count users, and relay device sync), deploy the tiny Cloudflare Worker in [`worker/`](worker/README.md) and build with:

```bash
VITE_API_URL=https://promodoro-api.<you>.workers.dev npm run build
```

The desktop CSP already allows `https://*.workers.dev`. If you host the endpoint anywhere else, add that origin to `connect-src` in `src-tauri/tauri.conf.json`. Without an endpoint nothing is sent: consent is remembered, and the answers still personalise the app.

### Sync, in short

Every synced row carries an `updatedAt` and every delete leaves a tombstone, so merging two devices is a repeatable, order-independent function (`src/sync/merge.ts`): the newer edit wins, a delete beats an older copy, event logs are unioned. The relay method derives a relay id and an AES-256-GCM key from a 100-bit pairing code, so the server only holds ciphertext it can't read. The user count is a separate, always-on daily ping (random id, platform and version) that is disclosed in Settings → About.

## Supporter keys (monetisation without a server)

```bash
npm run license:init                     # once: creates .license/private.key (git-ignored) + writes the public key into src/config/license.ts
npm run license:sign -- "ada@example.com"  # prints PROMO-xxxx.yyyy, send it to the supporter
```

Sell or tip through Ko-fi, Gumroad or Lemon Squeezy and email the key. Set `SUPPORT_URL` in `src/screens/SettingsScreen.tsx`. Keys only unlock cosmetics; the core app is free forever.

## License and legal

The code is free software under the [GNU AGPL-3.0](LICENSE). The name, the Pomo mascot and the icons are not part of that license (see [ASSETS.md](ASSETS.md)). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md).

[Terms & Privacy](TERMS_AND_PRIVACY.md) explains the data the app can send.

## Principles

1. **One-tap usefulness**: no account, no setup wizard, no mandatory tasks.
2. **Honest data**: planned, actual, paused, recovered and imported time are always distinguishable.
3. **Gentle by default**: nothing turns a missed session into a failure state. Promodoro makes no medical claims.

# Distraction blocking (research)

Research notes for blocking apps and websites during a focus session, written in December 2026.
Nothing here is built yet. The aim is to find what each of Promodoro's three shells
(Tauri on Windows, Capacitor on Android, the web PWA on iPhone/iPad/browsers) can actually do, and a
design that fits Promodoro's rules.

## TL;DR

| Platform | What's possible | Recommended approach | Effort |
|---|---|---|---|
| **Windows (Tauri)** | Full app control, no admin needed for apps. Real site blocking needs admin (hosts file) or a browser extension. | Rust watcher on the foreground window: minimise blocked apps and show Pomo. Match sites by **browser window title** in v1. | Small to medium |
| **Android (sideloaded APK)** | Real app blocking. Two routes: AccessibilityService or UsageStats polling. | **UsageStats + overlay** from a foreground service. Avoid Accessibility (see below). | Medium |
| **Web / PWA** | A web page can't see or block other apps or tabs. | Nothing on its own. Optional companion **browser extension** later. | Medium (separate product) |
| **iPhone / iPad (PWA)** | Real blocking needs a native app with Apple's Family Controls entitlement. The PWA can't. | An in-app **guide**: Screen Time limits, Focus filters, and a Shortcuts automation that opens Promodoro when a chosen app opens. | Small |

Recommendation: build it as a **gentle "pause" (default) with an optional firm mode**, active **only while a focus
timer is running**. **Android comes first**; Windows, the iOS/web guide and the extension come after.

**Status (Dec 2026): the Android version is built** (Usage access + a pause screen, see "What was built" below).

## Fit with Promodoro's rules

Promodoro has no streaks, no penalties, and honest labels. A hard blocker that scolds people clashes with that, so:

1. **Off by default.** Like *Study with friends*, it's invisible until switched on in Settings.
2. **Only during focus.** The list applies while a *focus* timer is running (not breaks, not paused timers, not overtime unless
   the person chooses). No schedules in v1: the timer is the schedule.
3. **Gentle by default.** Opening a blocked app shows Pomo with *"You're focusing on Math, 12:04 left."* and two
   buttons: **Back to focus** and **Open anyway (1 min)** / **for this session**. Nothing is locked.
4. **Firm mode is opt-in.** No "Open anyway" until the timer ends or is stopped. Stopping the timer always ends the
   block, so there's no way to get stuck.
5. **Honest, not judging.** Each interception is logged as an event. Stats can say *"Pomo caught 3 detours, you came
   back 2 times."* It never lowers or marks a session. A sticker for coming back could fit the Sticker Book.
6. **Local only.** The list and events stay on the device; no network calls.

## Platform details

### Windows (Tauri, `src-tauri/`)

The installer is per-user and needs no admin rights (README), and that rules a few things out.

**Apps: foreground-window watcher (recommended).**
- A Rust thread (alongside `alarms.rs`) runs only while a block is active. Every ~500 ms it calls
  `GetForegroundWindow` → `GetWindowThreadProcessId` → `QueryFullProcessImageNameW` to get the exe path.
  An event hook (`SetWinEventHook(EVENT_SYSTEM_FOREGROUND)`) can replace polling for instant reaction.
- On a match: `ShowWindow(hwnd, SW_MINIMIZE)` and bring Promodoro's mini/sticky-note window to the front
  with the Pomo prompt. **Don't kill processes**: it loses people's unsaved work and goes against the gentle tone.
- Needs the `windows` crate (features `Win32_UI_WindowsAndMessaging`, `Win32_System_Threading`,
  `Win32_UI_Accessibility` for the hook). No new Tauri permissions; the commands are custom.
- Picking apps: list running processes with a visible window, plus a "Browse for .exe" button
  (`dialog:allow-open` is already allowed). Store the exe file name (`discord.exe`) and a friendly label.

**Websites, three options:**
| Option | Works in | Catch |
|---|---|---|
| **Window title match** (v1) | Every browser | Matches tab titles like "YouTube" or "Reddit" on the *active* tab only. Approximate, but needs nothing extra. |
| Hosts file (`0.0.0.0 youtube.com`) | Every program | Needs admin, which the per-user installer doesn't have. Browsers cache DNS and DoH can bypass it. Cold Turkey does this, but it ships an elevated service. |
| Browser extension | Chrome/Edge/Firefox | Separate store listing and upkeep (see Web section). |

The window-title match uses the same watcher: if the foreground exe is a known browser (`chrome.exe`, `msedge.exe`,
`firefox.exe`, `brave.exe`, `opera.exe`), check `GetWindowTextW` against the site list's keywords.

### Android (Capacitor, `android/`)

Promodoro ships as a **sideloaded APK**, so Play Store policy doesn't apply, but Android's own sideloading rules do.

**Route A: AccessibilityService (not recommended).** Most store blockers use it: it reports app switches in under
100 ms and can read browser URL bars for site blocking. But:
- On Android 13+, sideloaded apps hit **"restricted settings"**: the user has to go to App info → ⋮ → *Allow
  restricted settings* before Accessibility can even be turned on. That's a rough onboarding step.
- Android 16's Advanced Protection Mode is reported to start limiting accessibility use by apps that aren't real
  accessibility tools.
- It's a heavy permission (it can read the screen) for an app whose README says it makes no network requests and
  keeps data private.

**Route B: UsageStats polling + overlay (recommended).**
- Permissions: `PACKAGE_USAGE_STATS` (the user grants *Usage access* in Settings), `SYSTEM_ALERT_WINDOW`
  (*Display over other apps*), and `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_SPECIAL_USE` (Android 14+ needs a
  foreground service type; `specialUse` fits, and sideloading avoids Play review of it).
- A foreground service runs **only while a focus timer is running**. It can share the existing ongoing
  "running timer" notification from `TimerNotificationPlugin`, which today is a plain notification, not a service.
- Every ~700 ms: `UsageStatsManager.queryEvents(now - 10s, now)`, take the latest `ACTIVITY_RESUMED` package.
  Known pitfall: ignore events stamped in the future, or the query can come back empty on some phones.
- On a match, show a full-screen overlay (`TYPE_APPLICATION_OVERLAY`) or launch a translucent Promodoro activity.
  Holding `SYSTEM_ALERT_WINDOW` exempts the app from Android's background-activity-launch limits.
- Latency is around 0.7–1 s (a blocked app flashes briefly). That's fine for a gentle pause.
- Listing apps to choose from: Android 11+ package visibility needs a `<queries>` entry for
  `MAIN`/`LAUNCHER` intents. That's enough, so `QUERY_ALL_PACKAGES` isn't needed.
- Websites on Android: not practical without Accessibility (URL bar reading) or a local VPN (DNS filtering).
  Both are heavy, so leave site blocking to Windows on desktop and the guide on mobile.

**Coming change to watch: developer verification.** Google's sideloading rules started on 30 Sept 2026 in Brazil,
Indonesia, Singapore and Thailand. A global rollout is reported for January 2027 but not confirmed. That affects
installing Promodoro at all, not blocking specifically, but it's worth tracking in its own issue.

### Web PWA (browsers, Chromebooks)

A web page can't see other tabs or apps, so the PWA can't block anything alone. A **companion extension** could:
- Use Manifest V3 `declarativeNetRequest` **session rules** (`updateSessionRules`) to redirect blocked sites to an
  extension page with Pomo while focus runs. Firefox supports the same API.
- Learn about focus starting and stopping from the PWA through `externally_connectable` (only Promodoro's web origin
  can talk to it). The desktop app could reach it too, via a native messaging host.
- Cost: a Chrome Web Store + Firefox AMO listing, review cycles, and a second codebase. Wait for real demand.

### iPhone / iPad (PWA)

Real blocking needs Apple's Screen Time API (`FamilyControls` + `ManagedSettings` + `DeviceActivity`). Since iOS 16,
an app can get **individual** authorization (no parent needed), and Opal and others use this. But:
- It needs a native Swift app (app extensions included) and Apple's **Family Controls distribution entitlement**,
  requested separately. Promodoro has no native iOS app, and building one means the App Store.
- People can revoke it easily in Settings, so it's still a soft block.

What the PWA *can* do is a guide screen (like `InstallGuide.tsx`):
- **Shortcuts automation:** *Automation → App → "Instagram" is opened → Run immediately → Open URL
  `https://<promodoro>/#focus`.* Opening a chosen app bounces the person to Promodoro, close to the Android
  experience, with no entitlement needed. Catch: *Open URL* opens Safari, not the Home Screen web app, and the two
  keep separate storage. Test whether the shortcut should instead show a notification or open the installed app.
- **Focus mode filters:** a "Study" Focus that hides chosen apps' notifications and Home Screen pages.
- **Screen Time → App Limits** for a firmer daily cap.

## How it would plug into the code

- **Settings** (`src/db/settings.ts`): `blocking: { on, mode: 'gentle' | 'firm', apps: BlockedApp[], sites: string[] }`,
  where `BlockedApp = { platform: 'windows' | 'android', id: string /* exe name or package */, label: string }`.
  Apps are per-device, so filter by platform. Site keywords can sync through the existing device sync.
- **Platform bridge** (`src/platform/types.ts`): add optional methods, following the `setMiniMode?` pattern:
  ```ts
  /** Start/replace (spec) or stop (null) intercepting the listed apps. */
  setBlocking?(spec: { apps: string[]; sites: string[]; firm: boolean; title: string; endsAt: number | null } | null): Promise<void>;
  /** Apps the person can pick from (running windows on desktop, launcher apps on Android). */
  listApps?(): Promise<Array<{ id: string; label: string; icon?: string }>>;
  /** Android: whether Usage access and Display over other apps are granted; opens the right Settings page. */
  blockingPermissions?(): Promise<{ usage: boolean; overlay: boolean }>;
  requestBlockingPermission?(which: 'usage' | 'overlay'): Promise<void>;
  ```
  `PlatformHandlers` gets `onDistraction(target: string, choice: 'back' | 'anyway')`.
- **Driving it**: `usePromodoroEngine.ts` already pushes `setStatus` whenever the running timer changes. Call
  `setBlocking` from the same place: a spec while a focus timer runs, `null` otherwise. The native side then needs
  no timer logic, and a crash or force-stop can't leave a block stuck on.
- **Event log** (`src/engine/types.ts`): add `'distraction': { target: string; choice: 'back' | 'anyway' }` with
  `timerId`. Append-only like the rest, so it can show as a memory jogger on the timeline and in stats.
- **UI**: a *Settings → Focus → Pause distractions* section (switch, gentle/firm, app picker, site keywords, the
  Android permission steps), and on web/iOS the guide instead of the picker.

## Order

1. **Android: Usage access + pause screen**: the first priority. Built (below).
2. **Windows apps + window-title sites**: small, no new permissions.
3. **iOS/web guide**: Shortcuts automation + Focus filters.
4. *(Later, on demand)* browser extension; native iOS app with Family Controls; an optional Accessibility-based
   "faster" mode on Android if the ~1 s delay bothers people.

## What was built (Android)

Why Usage access rather than an Accessibility service: Accessibility is what most store blockers use and reacts
faster, but on sideloaded apps (Android 13+) it sits behind "Allow restricted settings", it can read the screen,
and Android 16's Advanced Protection is reported to limit it. Usage access polling from a foreground service, with
a screen opened over the app, is the documented alternative app-lock apps have used since Android 5. Starting that
screen from the background relies on "Display over other apps", which Android's background-activity-start guide
lists as an exemption.

- `android/.../FocusGuardService.java`: a `specialUse` foreground service that runs only while a focus timer runs.
  Every 0.7 s it reads the newest `ACTIVITY_RESUMED` usage event (querying 5 s past now and ignoring events stamped
  later, the published fix for phones whose future-dated buckets make queries come back empty). Over a paused app
  it opens the pause screen. It skips work while the screen is off or locked, and stops by itself at `until`.
- `FocusGuardActivity.java` + `activity_focus_guard.xml`: Pomo's pause screen (own task, out of recents). "Back to
  focus" opens Promodoro; "Open anyway · N min" lets that app through (gentle mode only); Home/Back without a choice
  is noted as "left". Choices are kept in SharedPreferences until the app takes them.
- `FocusGuardPlugin.java` (`src/platform/focusGuard.ts`): list launcher apps (a `<queries>` entry, no
  `QUERY_ALL_PACKAGES`), check/open the two permissions (+ App info for "Allow restricted settings"), start/stop,
  take events.
- `usePromodoroEngine.ts` → `syncGuard()`: a guard only while the main timer is a running **focus** session;
  `null` on pause, break or done. A strict countdown passes its end time as `until`; Gentle Flow passes 0.
- Event log: `focus.detour` (`{ app, label, choice, timer }`), appended at the true moment. Settings shows a quiet
  7-day count. Nothing changes a session.
- Settings: `focusGuard` (device-only, kept out of backups and sync); *Settings → Pause apps during focus*.

Known limits: ~1 s before the pause screen appears; some makers' battery savers (Huawei, Xiaomi…) may kill the
service; if focus auto-starts while Promodoro is asleep, Android 15+ may refuse to start the service from the
background, so it starts the next time the app is open.

## Open questions

- Should an "Open anyway" grant last 1 minute, 5 minutes, or the rest of the session? Maybe let the person choose.
- Should a focus room in *Study with friends* show anything about detours? Default: no, keep it private.
- Should break timers apply a different list (e.g. block work apps during breaks)? Probably later, if ever.

## Sources

- [Android sideloading rules go global (Android Authority)](https://www.androidauthority.com/android-sideloading-rules-developer-verification-global-3737188/)
- [What changed on 30 Sept 2026 (Gadget Hacks)](https://android.gadgethacks.com/news/google-android-sideloading-restrictions-sept-30-explained/)
- [Android Advanced Protection and accessibility apps (Android Authority)](https://www.androidauthority.com/p-3640742/)
- [Blocking apps without an AccessibilityService (DEV)](https://dev.to/rexa/how-to-block-apps-on-android-without-an-accessibilityservice-5gog)
- [Removing AccessibilityService: latency trade-off (DEV)](https://dev.to/lui61140/why-i-removed-accessibilityservice-from-my-android-app-and-finally-got-into-play-store-4i52)
- [UsageStatsManager returning no foreground app (ProAndroidDev)](https://proandroiddev.com/why-usagestatsmanager-returned-no-foreground-app-on-a-real-android-phone-d98c58f9a98e)
- [UsageStatsManager reference](https://developer.android.com/reference/android/app/usage/UsageStatsManager)
- [Screen Time API, WWDC22](https://developer.apple.com/videos/play/wwdc2022/110336?time=192)
- [Individual authorization can be revoked easily (Apple forums)](https://developer.apple.com/forums/thread/727291)
- [declarativeNetRequest reference](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest)
- [Replacing blocking webRequest in MV3](https://developer.chrome.com/docs/extensions/develop/migrate/blocking-web-requests)
- [Cold Turkey user guide (hosts file approach)](https://getcoldturkey.com/support/user-guide)
- [Open Turkey (hosts + process kill design)](https://awesome.ecosyste.ms/projects/github.com%2Fbdcdo%2Fopen-turkey)

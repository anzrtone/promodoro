# Study with friends (design)

Promodoro's social layer: small private **study circles** and offline **week cards**. It is built on Promodoro's
rules: no streaks, honest labels, nothing to break, and a server that knows as little as possible.

## Rules

1. **It's off and invisible by default.** No tab, no badge, no network call until the person turns on
   *Settings → Study with friends*. Nobody using the app alone ever sees it.
2. **Small private circles only.** Joined with an invite code, up to 12 people. No global or subject leaderboards.
3. **Weekly window, then it resets.** The server keeps no history. Full history stays on the device.
4. **The group comes first, ranking is optional.** The headline is the circle's combined time. Each person can
   turn on *Show ranking* for their own view; until then the list is alphabetical.
5. **Honest labels do the anti-cheating.** Each entry shows *timed* and *recovered* minutes separately. A circle
   can choose to count only timed minutes.
6. **No penalties.** No kicking for missed hours and no "wake up" pokes. A 👋 wave is shown once, quietly, and
   never as an obligation.
7. **Leaving deletes your entry at once.** A circle nobody writes to for 14 days disappears.

## What a person sees

- **Settings → General → Study with friends**: one switch (off). Turning it on asks for a nickname and adds a
  **Friends** tab. Turning it off leaves every circle (deleting your entries) and removes the tab.
- **Friends tab**
  - A circle picker, plus *New circle* and *Join with a code* (at most 5 circles per device).
  - The headline: *"Your circle focused 31 h together this week."*
  - **Studying now**: who has a focus timer running, with the time worked so far, worked out on each phone
    from a start timestamp (nothing ticks on the server).
  - **Focus rooms**: *Open a focus room* starts your focus timer and invites the circle in; others tap *Join*.
    Leaving is just stopping your timer: *"You focused 52 min in the room with 3 others."* Nothing dies.
  - **This week**: every member, alphabetical (or ranked, if you turned that on for yourself), with timed and
    recovered minutes shown apart. Members whose entry is from an earlier week show "new week" and no number.
  - **Circle settings** (sheet): circle name, *Count only timed minutes* (shared by the circle), *Show ranking*
    (just you), *Show when I'm studying* (just you), the invite code, and *Leave circle*.
  - **A friend's week** (tap anyone, or yourself): an avatar, the week's bars per day with timed and recovered
    stacked, *What they focused on* (top subjects with their colours and minutes), and four tiles: focus sessions, longest session, typical session, rest taken. It closes with
    *"Focused on 3 days this week."* No averages to beat, no grades.
  - **Share this week**: a notebook page (1080×1350 PNG, the same paper as *Share my page* on the Timeline) with
    the circle's days, one line per person with their top subjects under their name and their own seven little bars,
    and a few handwritten notes (sessions and the longest one, rest taken, what the group mostly focused on, the
    biggest day). Friends show as an initial unless you switch on *Show
    friends' nicknames*, because a shared picture can travel beyond the circle. Made on the phone; no server.
  - **Week cards**: *Copy my week card*, *Add a friend's card* and *Share page* (you plus this week's cards).
    Works with no server at all.
  - **Avatars**: tap your avatar to pick Pomo in any outfit, or an emoji, on one of 8 colours. Presets only: no
    uploads, so there's nothing to store, moderate or leak.

## Week cards (no server)

A week card is a short signed string anyone can paste into a group chat:

```
PMD1.<payload, base64url JSON>.<Ed25519 signature, base64url>
payload = { v: 1, n: nickname, w: "2026-12-14" (Monday of the week), t: timed min, r: recovered min, k: public key,
            av: avatar, dt / dr / ns / lg / b: the same week detail circles share }
```

Each device makes its own Ed25519 key pair (tweetnacl, already used for supporter keys) the first time it makes
a card. The public key travels inside the card, so a card checks itself, and a friend's newer card replaces the
older one from the same key. Someone else can't make a card under your key. Cards older than last week are dropped.
Cards are kept on the device only. This is the option for builds with no server (`VITE_API_URL=off`) and for people
who would rather not use one.

## Study circles (tiny relay)

### Codes and keys

An invite code is 20 Crockford base32 characters (100 bits), the same format as the device-sync code. From it,
HKDF-SHA-256 (salt `promodoro-circle-v1`) derives:

| info | use |
|---|---|
| `id` | 128-bit circle id (hex), the only thing in the URL |
| `key` | AES-256-GCM key: every entry and the circle settings are encrypted with it on the device |
| `token` | 256-bit circle token. The server keeps only its SHA-256 and demands it for every request |

Each member also has a random 128-bit **member id** and a random 256-bit **member token**, made on the device that
joins. The server keeps only the token's hash, so only that device can change or delete its own entry.

### What each member writes (encrypted, ~300 bytes)

```ts
{ v: 1, n: "Ana", av: "pomo-gradcap.3", w: "2026-12-14", t: 412, r: 35,
  dt: [90, 60, 0, 120, 82, 40, 20], dr: [0, 15, 0, 20, 0, 0, 0], ns: 14, lg: 75, b: 96,
  sj: [["Biology", "#7FC8A9", 210], ["Maths", "#8FB8E8", 140]],
  s: 1734340000000 | null, rm: "<host member id>:<opened ms>" | null, wv: { "<member id>": ms }, at: ms }
```

- `av`: a preset avatar, Pomo in one of its outfits or an emoji, on one of 8 colours (`circles/avatars.ts`). Never an
  upload: a few bytes, drawn on each phone from art the app ships, and nothing to moderate. Outfits stay a supporter
  thank-you on your own Pomo, but every outfit is free as a friends avatar.
- `dt` / `dr`: timed and recovered minutes per day, Monday first. `ns`: focus sessions. `lg`: longest session.
  `b`: minutes of breaks (rest counts too). These feed the friend sheet and the shared week page.
- `sj`: the week's top five subjects, `[name, colour, minutes]`, biggest first (timed + recovered). Sessions with no
  subject, or beyond the top five, show as "Other or no subject". *Share my subjects* (on by default, in Settings
  and circle settings) turns this off for circles and week cards alike.

- `t` / `r`: this week's focus minutes, timed vs recovered (backdated, turned forward, claimed or added by hand).
  Imported sessions never count: they're history, not this week.
- `s`: the moment the current focus session effectively started (now minus its total so far), or null.
  Only sent with *Show when I'm studying* on.
- `rm`: the focus room this member is in, if any.
- `wv`: the latest wave this member sent to each other member, this week only.

Circle settings (also encrypted): `{ v: 1, name, timedOnly }`. Any member can change them.

### Server

One Durable Object (`CircleRoom`) per circle, in the existing Worker:

| Route | What |
|---|---|
| `GET /circle/:id` | the circle settings blob and every member's blob. Needs `x-circle-token` |
| `PUT /circle/:id/meta` | `{ blob }`: replace the circle settings. Needs `x-circle-token` |
| `PUT /circle/:id/m/:member` | `{ blob }`: write my entry. Needs `x-circle-token` and `x-member-token`. The first write claims the circle and the member slot |
| `DELETE /circle/:id/m/:member` | leave: delete my entry. When the last member leaves, the circle is erased |

Storage in the object: `auth` (circle token hash), `meta` (blob), and one `m:<member>` row per member
(token hash, blob, time written). Limits: 12 members (409 when full), 2 KB of base64 per entry, 512 bytes of settings.
Every write moves the object's alarm to 14 days ahead; when it fires, the object deletes everything. A single member's entry that hasn't been written for 14 days is also dropped (on the next read or join), so an entry whose device can no longer leave still goes even while the rest of the circle stays active.

No IPs, user agents, names or numbers are stored: the server can't read the blobs, and ranking happens on the phone.

### When the app talks to the server

- **Writes**: when a focus timer starts, pauses, resumes or ends (debounced a couple of seconds), on launch and when
  the week changes, and on a wave or a room. Skipped when the entry hasn't changed since the last write.
- **Reads**: when the Friends tab opens, on *Refresh*, and once a minute while the tab is on screen.

### Cost

- Storage: about 400 bytes per member. 10,000 circles of 8 people is about 32 MB, and old circles delete themselves.
- Compute: no timers or ranking on the server; each request is a couple of storage reads or writes.
- Requests: roughly 2–4 writes per focus session per circle, plus reads only while someone looks at the tab.

## Device-local

All of this (`settings.friends`) stays on the device: it's never in a backup, an export or a device sync. Joining the
same circle from two of your devices makes two members, so join from the device you time with most. Its weekly
numbers include sessions synced in from your other devices.

## Not built (on purpose)

- Global, subject or public leaderboards, history on the server, minimum hours, kicking, pokes, push notifications
  for waves.
- Hiding a week card inside the shared PNG: chat apps re-compress images and strip that data, so a pasted code is
  more reliable.

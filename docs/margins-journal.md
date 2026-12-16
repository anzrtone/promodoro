# Margins (design)

Promodoro's journal: a line or two written **between** things. Before a session, after one, during a break, or
when you notice you've drifted. It is Promodoro's take on *interstitial journaling* and is built on the same rules
as everything else here: no streaks, honest labels, nothing to break, and your words never leave your devices.

Visual drafts: [margins-mockup.html](margins-mockup.html) (open it in a browser; it has a Midnight Ink toggle).

## Where it comes from

Interstitial journaling was popularised by Tony Stubblebine as a replacement for the to-do list. At every break
or switch you write a few timestamped lines: what you just finished, the **first action** of what comes next
(David Allen's "next action"), and, if you like, how you feel. Anne-Laure Le Cunff (Ness Labs) describes it as
notes, to-do list and time tracking in one place, and points out that it makes two kinds of break visible:
*proactive* breaks (reflect, plan, check in with yourself) and *procrastination* breaks (writing "fell into a
Twitter hole, back to work" is how you notice where time went).

Promodoro already does part of this. The wrap-up sheet asks for a **margin note** and a **mood** after every focus
session (`timer.note`), and the Timeline draws the time between sessions as dashed **unlogged gaps** with memory
joggers. Margins fills in what's missing: writing outside a session, the "next" line, and reading the day back as
one written story.

### What's different from a plain journal app

A standalone interstitial journal is a list of lines. Promodoro knows *when you weren't focusing*, so a line written
in a gap explains that time without changing it. The gap stays honest ("unlogged 1h 12m") and now has words in it.
That is the whole idea: **the gaps get a voice, not a score.**

## Rules

1. **It's off and invisible by default.** One switch in *Settings → General → Margins journal*. With it off,
   Promodoro is exactly what it is today, including the existing margin note and mood on the wrap-up sheet.
2. **One line is enough.** No word counts, minimums, prompts that must be answered, or "you haven't written today".
3. **No streaks, nothing to break.** Stickers celebrate the habit, never regularity.
4. **Writing never changes time.** A line in a gap does not count as focus. Claiming the gap is still its own,
   explicit action (drag across it), and the line stays where it was written.
5. **Private.** Margins never go to study circles, week cards, the survey or the user count. They live in
   IndexedDB, are included in backups and JSON export, and travel between your own devices only through the
   existing end-to-end encrypted sync. *Share my page* leaves them out unless you switch them on for that page.
6. **Mood is free and optional.** The same four moods the wrap-up sheet already uses (great, good, meh, tough).
   No paywall, no mood maps or percentages: a coloured dot next to a line is all.
7. **"Next" suggests, it never files.** The "next:" line is offered as the next session's focus and can become a
   task with one tap. It never creates a task on its own.
8. **Turning it off loses nothing.** Lines stay on the device (and in backups) and come back if you turn it on again.
   *Delete all margins* is a separate, confirmed action in the same settings card.

## What a person sees

### Settings

- **Settings → General → Margins journal**: one switch (off), with one sentence under it:
  *"Jot a line between sessions: what you just did, what's next, how it's going. Only on this device and yours."*
- Once on, a small card with:
  - **Ask "what's next?" after a session** (on)
  - **Turn typed "next:" and "tomorrow:" into plans** (on): see *Typed plans*
  - **First line of the day** (on): an in-app prompt on the first launch of the day
  - **Close the page** (on): an in-app prompt when the day's last session wraps up, or after the daily report time
  - **Nudge me after a long gap** (off): see *Nudges*
  - **Delete all margins…** (confirmed)

### Wrap-up sheet (after a focus session)

The existing lined box keeps its margin note and mood row. Under it, one more line in the same handwriting:

```
margin note: what did you work on?      ← already there
next: the first thing you'll do next    ← new, only with Margins on
felt  😊 🙂 😐 😮‍💨                       ← already there
```

Both lines are optional and *Start break*, *Keep going* and *Skip* save them as they do today. With Margins on,
the margin note's 200-character cap is lifted and it grows like the jot sheet, so a session's note can be as long
as a margin line (and shows whole on the day's page).

### Focus screen

- **Up next**: when the last wrap-up had a "next:" line, a small sticky note under the timer card reads
  *"Up next: outline section 3"* with **Start focus on this** and **Make it a task**, plus a ✕ to put it away.
  It goes away once a session starts or a newer line replaces it, and it is never shown after the day ends.
- **Jot** (pencil) button next to *side timer*, shown when the timer is idle, paused or on a break. During a focus
  session it is tucked into the card's overflow so it never competes with the timer.
- The jot sheet: the time (editable, so "I meant to write this at 10:40" is fine), one lined line that grows
  as you write (no practical length limit: a line or a page), the four moods, and **Add to the page**. Enter
  saves; Shift+Enter starts a new paragraph. **⤢** turns the same sheet into a full page for longer thoughts
  (always full page on phones once the text passes a few lines). Pomo sits at the corner with a pencil.

### Typed plans: `next:` and `tomorrow:`

A plan has its own labelled line everywhere (the wrap-up's **next:**, the jot sheet's **next:**, *Close the page*'s
**tomorrow:**). The visible line is how people learn the habit. For people who write in one go, typing the label
works too:

- **What counts**: a line of the text that *starts* with `next:` or `tomorrow:` (any capitalisation, spaces allowed
  before the colon). Mid-sentence uses ("what's next: no idea") and other spellings are left alone.
- **While typing**: the label turns tomato red on a light wash and the rest of that line gets a dotted underline,
  the same way on every surface (jot sheet, wrap-up note, *Close the page*, editing on the day's page). The plan
  line below fills in as you type, marked *from your text ↑*, so you see where it will go before saving.
- **On save**: that line is taken out of the text and becomes the entry's plan. If there are several, the last one
  wins. `next:` is today's plan; `tomorrow:` is tomorrow's, whatever kind of entry it was typed in, and becomes the
  next morning's *Up next*. A label with nothing after it stays as plain text.
- **The plan line still wins if you touched it**: typing into the plan line yourself stops the mirroring; then a
  typed `next:` line only fills it while it's empty.
- **Editing later**: on the day's page an entry opens with its plan written back as a `next:` / `tomorrow:` line,
  so changing or deleting a plan is just editing that line. Deleting it removes the plan.
- **Off switch**: *Turn typed "next:" and "tomorrow:" into plans* in the Margins card. Off, nothing is highlighted
  or moved, and those words stay ordinary text. There's no other escape syntax to learn.

The highlight is a mirror layer painted under a see-through text box (the text box stays a plain `<textarea>`,
so typing, selection, autocorrect and screen readers behave normally; the mirror is `aria-hidden`).

### First line / close the page

Two small sticky notes with Pomo, in-app only, shown at most once a day each and dismissed with one tap:

- *"Good morning! First line of the day?"* (what's on your mind, what you hope to get to)
- *"Close today's page?"* (how it went, anything to carry over). The answer can carry a "tomorrow:" line that
  becomes tomorrow's *Up next*.

They are suggestions. Ignoring them is the same as dismissing them; there's no badge and nothing piles up.

### Timeline

- **Day strip**: each line is a small ink tick with a dot (the mood colour, or ink if none) at its time, above the
  lanes. Ticks inside a gap sit on the dashed block; hovering or tapping shows the line. Lines written in a gap
  give the gap's hover text the line instead of "Unlogged time".
- **The page** (the list under the strip): lines are interleaved with sessions in time order, in the hand font,
  with their time in the margin:

  ```
  09:12  ✎ first line: nervous about the stats quiz, start with chapter 4
  09:15  ● Focus · Statistics            48m       "worked through 4.1–4.3"
                                                    next: practice problems 4.4
  10:03  ✎ fell into YouTube, back now 😮‍💨              (inside "unlogged 41m")
  10:44  ● Focus · Statistics            25m
  ...
  18:30  ✎ closed the page: good day overall. tomorrow: 4.5 + email Ms. Rahman 🙂
  ```

- A session's margin note shows on its own row as it does today; Margins doesn't move or copy it.
- Long lines show their first **two lines** (paragraph breaks flattened) with **read more ›**. Tapping opens the day's page at that line.

### The day's page (one page per day)

Each day has **one page** that holds all of that day's margins, top to bottom like a diary page. It is not a
separate screen per line: every place a line or margin note appears only *previews* it, and a tap opens **that
day's page**, scrolled to the line and briefly highlighted. That covers:

| Where | Opens the day's page at |
|---|---|
| Timeline day strip: an ink tick (the tooltip shows the first line + *tap to read*) | that line |
| Timeline → *The page*: a line row, or a session row with a margin note or "next:" | that line / that session |
| Timeline → *The page* header: **📖 Today's margins** | the top |
| Focus screen → *Up next*: *from your 10:03 wrap-up ›* | the session it came from |
| Session editor (pencil on a session) | that session |
| Stats → a day's detail, Week view day list | the top of that day |

What the page shows:

- **Header**: *Tuesday, Dec 15 · today*, then *3h 42m focused · 8 lines*, **⤢** (full page) and **✕**.
- **The page**: lined paper with the time in the margin. In time order:
  - **lines** in the hand font, whole, paragraphs kept, with the mood as a small face and any "next:" /
    "tomorrow:" line under them; *first line* and *closed the page* are marked as such;
  - **session stamps**, small and quiet (*● Focus · Statistics · 48m*), with that session's margin note and
    "next:" written under them;
  - **unlogged stamps** (*unlogged 41m*, dashed), so a line written in a gap visibly sits inside it. Stamps are
    read-only: the page never turns into a place to claim time.
- **Editing in place**: tap a line (or a session's note) and it becomes editable right where it is, with **Save**,
  **Cancel** and **Delete** (confirmed; it goes from every synced device). Only one line is open at a time.
- **Writing**: *today's* page ends with a **now** line, *write a line…*. Enter adds it at the current time,
  Shift+Enter starts a new paragraph. Past days have no write line; a line for an earlier time goes through the
  jot sheet's editable time.
- **Footer**: **‹ Mon, Dec 14** and **Wed, Dec 16 ›** turn to the day before or after, skipping days with no
  margins and no sessions. There is no "next line" button: scrolling is how you read a page.
- **Size**: a sheet on a computer or tablet, a full page on phones (narrower than 640 px); ⤢ switches either way.
  Esc closes (or cancels an open edit first), ← → turn the page when not typing, focus returns to what opened it.
  It is a proper dialog for screen readers (`role="dialog"`, labelled by the date).

The day's page is the only place a line is edited, so editing works the same wherever you came from. Days are a
**view**, not stored pages: the page is built from that day's `Jot`s and sessions, so there is nothing new to
sync or migrate.

Share my page is the one exception: a picture can't be tapped, so long lines are cut to their first line with "…".

### Share my page

A **Include my margins** toggle on the share sheet, **off** by default and not remembered, because a shared picture
can travel. When on, up to six lines appear as handwritten notes down the page's margin, each cut to its first
line with "…" when longer.

### Stickers

| id | title | blurb | hint |
|---|---|---|---|
| `first-margin` | Thinking out loud | Your first line in the margins. | Jot a line in Margins |
| `wrote-it-down` | Wrote it down | You noticed where the time went and said so. That's the hard part. | Write a line during unlogged time |
| `closed-the-page` | Closing the page | A day, wrapped up in your own words. | Close the page at the end of a day |

None of them count days or require writing on consecutive days.

### Nudges

Off by default even with Margins on. When turned on: if the app is open (or a break has ended) and no session or
line has happened for **an hour** (30 min to 3 h, only between hours you choose), Pomo shows one quiet sticky note,
*"Been a while. A line about the last hour?"* On Android and desktop it can be a notification instead, using the
same channel as the daily report. At most one per gap, never during a running session, never with a sound.

## Data

A new synced table, kept apart from subject `Note`s and from the session's own `note`:

```ts
export type JotKind = 'jot' | 'open' | 'close';

export interface Jot {
  id: string;
  /** When it was about (editable), not when it was typed. */
  ts: number;
  day: string;            // localDay(ts)
  text: string;           // plain text, paragraphs kept; soft cap 20 000 characters (a long page, not a novel)
  kind: JotKind;
  mood?: Mood;
  /** The plan attached to this jot: its own line, or a typed "next:" / "tomorrow:" line moved here on save. */
  next?: string;
  /** The plan is for tomorrow (typed "tomorrow:", or written on Close the page). */
  nextTomorrow?: boolean;
  /** Written in a session's wrap-up: the session it belongs to. */
  sessionId?: string;
  boardId?: string;       // optional subject
  createdAt: number;
  updatedAt: number;      // sync: newer edit wins
  deleted?: boolean;      // sync: tombstone
}
```

- The wrap-up's "next:" line is stored on the **session** (`timer.note` gains `next?: string`) so it stays with the
  session it came from (typed `next:` lines in the wrap-up note move there too). *Up next* reads the latest `next`
  for today from a session or jot, or, first thing in the morning, the latest `nextTomorrow` plan from the day before.
- Dexie: `jots: 'id, day, ts, updatedAt'` in a new schema version. Sync and merge follow the existing rules in
  `src/sync/merge.ts` (newer `updatedAt` wins, tombstones beat older copies).
- Export: included in JSON export and backups; CSV export gets a separate `margins.csv` (time, kind, mood, text, next).
- Settings: `margins: { enabled: false, askNext: true, firstLine: true, closePage: true, typedPlans: true, nudge: false,
  nudgeAfterMin: 60, nudgeHours: [9, 21] }`. Unlike `friends`, these **are** carried between devices by sync, since
  nothing about them is device-specific.

## What we deliberately don't do

- No mood map, percentages, "average mood" or mood trends in Stats. A day isn't graded.
- No reminders by default, and no notification sound for any of them.
- No AI summaries, no sentiment analysis, nothing that reads the words.
- No sharing of margins with circles, ever, even as a count.
- Nothing behind the supporter key: Margins is part of the free core.

## Open questions

- Should a line written during a running focus session (from the overflow) appear inside the session's row on
  *The page*, or as its own row? Draft: its own row, so the session row stays clean.
- Should *Up next* survive past midnight? Draft: only a `close` jot's "tomorrow:" line does.

## Sources

- Tony Stubblebine, [Replace Your To-Do List With Interstitial Journaling](https://betterhumans.pub/replace-your-to-do-list-with-interstitial-journaling-to-increase-productivity-4e43109d15ef)
- Ness Labs, [Interstitial journaling: combining notes, to-do and time tracking](https://nesslabs.com/interstitial-journaling)
- MDOSSAN, [Interstitial Journaling](https://play.google.com/store/apps/details?id=dev.mdossan.interstitialjournaling) on Google Play (the app that prompted this)

## As built (branch `feature/margins`)

Decisions made while building, where the doc above left room:

- **✎ jot** sits next to "+ side timer" and hides while a focus session is running, so it never competes with the timer.
- **Nudges** are in-app notes only (no system notifications, no sound).
- **Close the page** shows from 18:00, at least 20 minutes after the last session, on days with focus.
- **Session rows** on the Timeline still open the session editor; Margins lines, ticks, Up next and the "margins" button open the day's page.
- **Stats** has no entry point to the day's page yet.
- A typed plan only counts at the **start of a line**; `next:` mid-sentence stays text (as specified above, confirmed in testing).
- With typed plans switched off, editing a line on the day's page keeps its plan as it was.

Code: `src/engine/margins.ts` (pure rules), `src/db/margins.ts` (storage), `src/components/margins/*` (UI), `tests/margins.test.ts`.

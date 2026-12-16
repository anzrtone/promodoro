/**
 * The dev log: one page per release, newest first. It ships inside the app so it works offline and shows
 * "what's new" after an update. Add a page here whenever package.json's version changes
 * (tests/devlog.test.ts fails until you do).
 */
export type ChangeKind = 'new' | 'better' | 'fixed';

export interface DevLogEntry {
  version: string;
  /** ISO date, shown in the page's hand-written heading. */
  date: string;
  /** One cozy line from Pomo. */
  note: string;
  changes: Array<{ kind: ChangeKind; text: string }>;
}

export const KIND_LABEL: Record<ChangeKind, string> = { new: 'New', better: 'Better', fixed: 'Fixed' };

export const DEVLOG: DevLogEntry[] = [
  {
    version: '0.1.13',
    date: '2026-12-16',
    note: 'Two new things to switch on if you want them: a little journal for the moments between sessions, and on Android, a gentle pause for distracting apps.',
    changes: [
      { kind: 'new', text: 'Margins (off unless you turn it on in Settings): jot a line between sessions about what you just did, what’s next and how it’s going. Lines in unlogged time explain the gap; they never count as focus.' },
      { kind: 'new', text: 'Margins: start a line with “next:” or “tomorrow:” and it becomes a plan. Your latest plan comes back as Up next on the Focus screen, and the wrap-up asks “next:” under the margin note.' },
      { kind: 'new', text: 'Margins: every day gets one page. Open it from the new Margins tab, the Timeline or any line, edit lines in place, and turn the pages with ‹ › or the arrow keys.' },
      { kind: 'new', text: 'Android: Pause apps during focus (off unless you turn it on in Settings). Pick apps, and while a focus timer runs Pomo asks before you open one. Gentle by default with “Open anyway”, or firm until the session ends.' },
      { kind: 'better', text: 'Margins stay on your devices: in backups and end-to-end encrypted Sync only, and left out of Share my page unless you include them.' },
    ],
  },
  {
    version: '0.1.12',
    date: '2026-12-16',
    note: 'Using Promodoro in a browser? Pomo can now show you how to put it on your Home Screen, step by step.',
    changes: [
      { kind: 'new', text: 'Web app: a one-page guide to adding Promodoro to your Home Screen, with the right steps for iPhone, iPad, Android or a computer. It pops up once on phones and tablets, and “Show me how” in Settings opens it any time.' },
      { kind: 'better', text: 'On Android and computers that offer it, the guide has a one-tap Install button. Inside Instagram, TikTok and other apps’ built-in browsers, it shows how to open Promodoro in your real browser first.' },
    ],
  },
  {
    version: '0.1.11',
    date: '2026-12-16',
    note: 'Pomo made some friends! Study alongside people you know, if you want to. It stays off until you turn it on.',
    changes: [
      { kind: 'new', text: 'Study with friends (off unless you turn it on in Settings): small private circles you join with an invite code. See the week your circle focused together, who’s studying now, and open a quiet focus room. No streaks, no pokes, and the numbers start fresh every week.' },
      { kind: 'new', text: 'Tap anyone in your circle to see their week: day by day, what they studied, their longest session and the rest they took. Timed and recovered minutes are always kept apart.' },
      { kind: 'new', text: 'Share your circle’s week as a notebook page, like the day and stats pages. Friends show as an initial unless you choose to show their nicknames.' },
      { kind: 'new', text: 'Week cards: no circle needed. Copy a signed card with your week into any group chat, and paste a friend’s card to add them.' },
      { kind: 'new', text: 'Pick an avatar for your friends to see: Pomo in any outfit, or an emoji, on a colour you like. Every outfit is free as an avatar.' },
      { kind: 'new', text: 'Seven new outfits for Pomo: a grad cap, reading glasses, sunglasses, a wizard hat, a bow, a beanie and a crown.' },
      { kind: 'new', text: 'Promodoro now runs as a web app you can install on iPhone, iPad and any computer, with alarms that still ring while it’s closed.' },
      { kind: 'better', text: 'Everything a circle shares is encrypted on your phone first. The server can’t read it, keeps no history, and forgets a circle nobody has used for 14 days. You can stop sharing your subjects, or when you’re studying, at any time.' },
    ],
  },
  {
    version: '0.1.10',
    date: '2026-11-12',
    note: 'Typing no longer comes out as a pile of repeated letters on some Android keyboards.',
    changes: [
      { kind: 'fixed', text: 'On some Android phones with predictive keyboards, every text box repeated letters as you typed (“saara” became “ssasaasaarsaara”). They now type normally.' },
    ],
  },
  {
    version: '0.1.8',
    date: '2026-11-07',
    note: 'Pomo stopped slamming your notification bar shut, and lets you fix up a session right when it ends.',
    changes: [
      { kind: 'new', text: 'The “Session complete” card has a pencil: change the times, label, subject, margin note or mood on the spot, without hunting for it on the timeline.' },
      { kind: 'fixed', text: 'Pausing, resuming or finishing from the Android timer notification no longer closes your notification bar. It stays open and shows the new state.' },
    ],
  },
  {
    version: '0.1.7',
    date: '2026-11-05',
    note: 'Pomo got the Focus mode ring turning properly on Android, and you can press anywhere on the dial again.',
    changes: [
      { kind: 'better', text: 'Press anywhere on the Focus mode dial to set the time right there, then keep dragging. A tap that only wakes a faded screen leaves your time alone.' },
      { kind: 'fixed', text: 'Dragging the Focus mode ring on Android no longer scrolls the page or stops partway round.' },
    ],
  },
  {
    version: '0.1.6',
    date: '2026-11-05',
    note: 'Pomo sorted out a mix-up on the timeline and loosened up the Focus mode ring, so it turns the way a dial should.',
    changes: [
      { kind: 'better', text: 'The Focus mode ring is much nicer to drag: it glides with your finger or mouse, shows the time you’ll land on, and settles on the nearest minute when you let go.' },
      { kind: 'better', text: 'The ring is easier to grab, and the knob swells while you hold it. It moves from where it is instead of jumping, so a stray tap won’t change your time.' },
      { kind: 'fixed', text: 'Changing a session’s subject on the timeline now changes the name it shows too. A label you wrote yourself stays as it is.' },
      { kind: 'fixed', text: 'The Focus mode ring now answers your first touch after the screen goes quiet, and holding still mid-drag no longer cancels it.' },
    ],
  },
  {
    version: '0.1.5',
    date: '2026-10-29',
    note: 'Pomo learned to flip back through your days, months and years, lets you fix the times on anything you logged, and got a lot quicker on its feet.',
    changes: [
      { kind: 'new', text: 'Stats opens on a single day now, with an hour-by-hour chart, your longest sitting and how close you got to your daily goal.' },
      { kind: 'new', text: 'Stats ranges are now 1 day, 7 days, Monthly and Yearly, with ‹ › arrows (just like the timeline) to step back through past days, months and years. Tap “Today” to jump back.' },
      { kind: 'new', text: 'Change when a session happened: tap the pencil next to “when” to pick a new day, start or end. Worked time, totals and stats update to match.' },
      { kind: 'better', text: 'A month or year in progress is compared with the same stretch of the one before (“the same days of September”), not the whole thing.' },
      { kind: 'better', text: 'Switching tabs is much faster, and the app no longer slows down while a timer is running.' },
      { kind: 'better', text: 'The notification timer keeps up even while the app sleeps: at zero it flips into a “+” overtime count, or tidies itself away when the session is over.' },
      { kind: 'better', text: 'The notification timer is slimmer, with more room for the clock.' },
      { kind: 'better', text: 'Memory joggers (“You opened Promodoro at 5:12 PM”) are cleared once their day is over, so your notebook stays light.' },
      { kind: 'better', text: 'Synced notebooks can now only be changed by your own paired devices, with no exceptions for older versions of the app.' },
      { kind: 'better', text: 'The “Nice to meet you” sticker has a new Pomo, and an empty day page now shows a sleepy one.' },
      { kind: 'fixed', text: 'A paused overtime timer in the notification no longer shows a stray “+” sign.' },
    ],
  },
  {
    version: '0.1.4',
    date: '2026-10-23',
    note: 'Pomo moved into your notification bar, checks in with a report before bed, hands out seven new stickers, and keeps your synced notebook locked up tight.',
    changes: [
      { kind: 'new', text: 'A live timer in your Android notification bar. It ticks on its own, even with the app closed, with a Pause button while it runs.' },
      { kind: 'new', text: 'When you pause, the notification offers Resume and Stop, so you can pick up or finish without opening the app.' },
      { kind: 'new', text: 'A daily report arrives each evening (10 PM by default) telling you how long you focused. Tap it to open your Stats. Pick the time in Settings, or switch it off. Days with no focus get no report.' },
      { kind: 'new', text: 'Seven new Pomo stickers: a FINISH ribbon, a 100-hour medal, a moving box with a plant, nerd glasses, a nap on a cloud, a sleepy zzz and a happy wiggle.' },
      { kind: 'new', text: 'Syncing between your devices is now locked with a secret key made from your pairing code, so only your own devices can change or delete what’s stored.' },
      { kind: 'new', text: 'After you sync, the button rests for 10 seconds and says “Synced just now.”' },
      { kind: 'better', text: 'Every sticker now has a proper white die-cut outline, so the new ones sit alongside the older ones.' },
      { kind: 'better', text: '“Done is done”, “Welcome back”, “Rest counts”, “Ten pages”, “100 hours”, “Moving in” and “Backup buddy” each have their own Pomo now, so fewer stickers share a face.' },
      { kind: 'better', text: 'The “Ten pages” blurb now matches the nerd Pomo (“Pomo is very impressed”).' },
      { kind: 'better', text: 'The sync server slows down anyone who sends too many updates in a minute. It never keeps their address.' },
      { kind: 'better', text: 'If a sync is refused or slowed down, the app tells you why and what to do next.' },
      { kind: 'better', text: "The daily report's total counts overtime, and a new “Timer in the notification bar” switch in Settings takes you back to the simple notification." },
    ],
  },
  {
    version: '0.1.3',
    date: '2026-10-23',
    note: 'Your tasks finally behave, and Pomo learned to hum instead of shout in overtime.',
    changes: [
      { kind: 'new', text: 'Choose what happens when a timer goes into overtime: ring, vibrate only (the new default) or nothing.' },
      { kind: 'new', text: 'Rename a task by tapping its name (hold it in focus mode).' },
      { kind: 'new', text: 'Drag tasks by the grip in the margin to put them in your own order.' },
      { kind: 'new', text: 'Pick or change the subject straight from focus mode.' },
      { kind: 'new', text: 'Tap the empty space on the timer card to jump into focus mode.' },
      { kind: 'better', text: 'New tasks write themselves in and deleted ones slide away, instead of just popping.' },
      { kind: 'better', text: 'You can add a task from focus mode even when the list is empty.' },
      { kind: 'better', text: 'Any preset can be deleted now, not just the ones you made.' },
      { kind: 'better', text: 'A tidier Settings page, with the Support me badge in place of the tip jar.' },
      { kind: 'fixed', text: 'The "kept counting" overtime note now clears once the session ends, instead of following you into your break.' },
      { kind: 'fixed', text: "Moving a task to another subject no longer makes it vanish from today's tasks." },
      { kind: 'fixed', text: 'The Vibrate setting is now respected by Android alarms.' },
    ],
  },
  {
    version: '0.1.2',
    date: '2026-10-22',
    note: 'The notebook learns to talk: now Pomo can tell you what changed.',
    changes: [
      { kind: 'new', text: 'The dev log and update notices you are looking at now.' },
      { kind: 'new', text: 'A pill in the sidebar and a dot on Settings when a new release is out on GitHub.' },
      { kind: 'new', text: 'Contact info, a Discord invite and a Support me badge.' },
      { kind: 'better', text: 'Focus Mode, the task note, stats and timeline got a round of polish.' },
      { kind: 'better', text: 'Checking off a task is now always your call, never automatic.' },
    ],
  },
  {
    version: '0.1.1',
    date: '2026-10-22',
    note: 'A small one: a little housekeeping so every download can be checked.',
    changes: [
      { kind: 'better', text: 'Release downloads now come with checksums so you can verify them.' },
      { kind: 'better', text: 'Terms & Privacy and a Danger zone for wiping data.' },
      { kind: 'fixed', text: 'Test and source builds never talk to the official server.' },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-10-21',
    note: 'Hello, world! Pomo and the notebook are open for business.',
    changes: [
      { kind: 'new', text: 'The focus timer with gentle Flow overtime and missed-time recovery.' },
      { kind: 'new', text: 'Subjects, an honest history timeline, stats and stickers.' },
      { kind: 'new', text: 'Automatic backups, device sync and CSV import from Forest and Flow.' },
      { kind: 'new', text: 'Windows and Android apps.' },
    ],
  },
];

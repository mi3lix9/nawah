# Status rules

Status rules set my status for me: **When** something happens → **set** a status → **until** it ends. A person sets them up once, or starts from a template, and their status then follows their day. Hybrid work is the main example (On site at the office, Remote on other work days, a lunch break, Off work in the evening), but the same rules cover sleep, the gym, a commute, family time and classes.

It ships as **one PR** on `feat/status-automations`, in two parts:

| Part | Scope | Migration |
|---|---|---|
| A · Rules and time | Rule engine and timer on the server, schedule and date triggers, presets, pause, the manual-status hand-back, web and phone settings | `0036_status_rules` |
| B · Places | Places, geofences on the phone, arrive / leave / between-two-places triggers, the "Always" location permission flow | (same migration) |

Out of scope, for later: prayer times (the owner has a design of their own; ask before starting), calendar busy, Wi-Fi name as a place, driving or workout detection, auto-reply, Bots reading or setting my status over MCP, and sharing rules with someone else.

The contract is `packages/contracts/src/statusRules.ts` plus the new RPCs in `rpc.ts`. Every field this adds to a payload the server sends gets `Schema.withDecodingDefaultKey(...)`, with a test that decodes a payload without it.

## Owner decisions (2026-12-20)

| Question | Decision |
|---|---|
| Work only, or general? | General rules. Hybrid work is the first preset, not a special mode |
| Do others see that a rule set my status? | No. Others see the plain status. Only I see "via Hybrid work" |
| A manual status with no "clear after" | It holds until the next rule starts, then the rules take over |
| Do not disturb I turn on by hand | It holds until its own end, or until I turn it off; no rule ends it. The rules go on with the text meanwhile, and with everything after (decided 2026-12-27) |
| Default work week | Follows the device's region: Sun–Thu in Saudi Arabia and the other Sun–Thu countries, Mon–Fri elsewhere; editable in every preset |
| Prayer times | Later, owner's own design |
| Shipping | One PR, both parts |

## Model

- **Rule**: `id`, `name` (1–40), `emoji`, `enabled`, `when`, `only?`, `set`, `until`.
  - `when` is one trigger:
    - `schedule`: `days` (0–6, Sunday = 0), `start` and `end` as `HH:MM`. An `end` earlier than `start` runs past midnight (Sleep 23:00–07:00).
    - `date`: `from` and `to` as ISO local date-times (a trip, a day off).
    - `place`: `placeId`; true while I'm inside it (part B).
    - `between`: `fromPlaceId`, `toPlaceId`, `maxMinutes` (5–180, default 60); true from leaving the first place until I arrive at the second or the time runs out (the commute, part B).
  - `only` (optional) narrows any trigger to a `schedule` window ("At Gym, only 05:00–23:00"; "At Office, only on work days").
  - `set`: `emoji?`, `text?` (the same limits as `CustomStatus`), `dnd` (bool), `away` (bool: show as Away even while online).
  - `until`: `trigger-end` (default), or `trigger-end` capped by `maxMinutes` ("leave Gym, or at most 3 h").
- **Rule group**: `id`, `name`, `emoji`, `presetId?`, `enabled`, `rules[]`. A preset installs one group ("Hybrid work · 4 rules"); a rule I make by hand is a group of one. Groups are ordered by `position`, and so are the rules inside a group.
- **Place**: `id`, `name` (1–32), `emoji`, `radius` (100, 200 or 500 m). **The server never stores coordinates.** The pin lives only on the phone that made it (see part B).
- **Settings**: `paused` (null, a time, or `forever`), `timeZone` (IANA, from the device that last saved rules; the engine runs in it).

## Who wins

1. **Manual status** (`me.setStatus`). With "clear after", it holds until that time. Without, it holds until the winning rule changes, then the rules take over. **Do not disturb** that I turned on myself is apart: it holds until `dndUntil`, or until I turn it off, over whatever rule wins. A rule's own Do not disturb stays the rule's when I only change the text over it (`dndUntil` left out)
2. **The first matching rule**, in list order (group position, then rule position). Presets go in at a sensible place: short events (Gym, Commute) above long ones (Work, Sleep). I can drag to reorder.
3. **Nothing matches**: my custom status and DND are cleared to what I last set by hand with no rule active (usually nothing), and presence is plain Online / Away.

Pause freezes my status as it is (it becomes a manual status with no rule behind it) and stops the rules until the pause ends.

## A · Rules and time

### Server (`apps/server/src/status-rules/`)

- `StatusRuleEngine.ts` is pure, with no Effect services: `evaluate(groups, places, placeState, now, timeZone) → { rule, since } | null` and `nextChange(...) → Date | null` (the next schedule edge, date edge, `maxMinutes` cap or stale place signal). This is where most tests go.
- `StatusRulesService.ts` handles CRUD, presets, pause and place events, then asks the person's `Presence` entity to re-evaluate.
- The **`Presence` entity** gets `EvaluateRules`. It runs the engine and writes `custom` and `dnd` the same way `SetStatus` does, then publishes `PresenceChanged` only on a real change. It keeps one timer for `nextChange`, the same way a custom status `until` clears itself today. After a restart, the entity re-evaluates when it wakes, and `StatusRulesSweeper` (a singleton, every minute) wakes the entities of people whose stored `next_change_at` has passed. So time rules fire even while every device is off.
- `away: true` makes derived presence `away` while online. It never turns `offline` into `away`.

### Contract and RPCs

| Method | Input | Output |
|---|---|---|
| `statusRules.get` | – | `{ groups, places, paused, timeZone, active }` |
| `statusRules.saveGroup` | id (null = new, added at the end), draft (rules replaced as a whole) | state |
| `statusRules.deleteGroup` | id | state |
| `statusRules.reorder` | ids[] | state |
| `statusRules.pause` | until (time, `PAUSE_FOREVER`, or null to resume) | state |
| `statusRules.savePlace` / `deletePlace` | id, draft (name, emoji, radius) | Place / state (rules using a deleted place turn off) |
| `statusRules.placeEvent` | placeId, kind `arrived \| left`, at, deviceId | – |
| `statusRules.setTimeZone` | IANA zone | – |

- The state (`StatusRulesState`) is `{ groups, places, pausedUntil, timeZone, active: { groupId, ruleId, since } | null, nextChangeAt, inside }`. The engine is pure and shared: `packages/contracts/src/statusRulesEngine.ts` (`evaluateRules`, `nextRulesChange`, `manualHolds`). Rule ids (`sr_…`) are made by the client and must be unique in my account. It is sent only to me: in `statusRules.get` and in `StatusRulesChanged`, a new LiveEvent sent to my own sessions, so every device of mine stays in sync. `Status` (what others get) does not change.
- Up to 30 groups, 10 rules per group, and 20 places per person (iOS caps geofences at 20 per app).

### Templates (`packages/client/src/statusPresets.ts`)

Shared by web and phone. A template is a starting point, not a mode: tapping one opens **my own copy** in the new rule set editor (name, one Days row, its rules to change, remove or add), and nothing is saved until Save. A saved set keeps `presetId` only to rank it; it never changes when the template does, and the same template can be used twice. Each template is a function `(params, text) → StatusRuleGroupDraft`, with a rank that places it in my list (`orderWithNew`): 0 events, 1 work and study, 2 sleep. Work days start from the device region (`Intl.Locale` week info, with a fallback table).

The **Days row** (`sharedDays` / `withDays`) shows the days most of a set's time windows share; changing it moves every window on those days and the days off with them (Sun–Thu → Mon–Fri also turns the Fri–Sat weekend into Sat–Sun). Sets with no time windows (Gym) have no Days row. Saved sets show the same row.

| Template | Rules |
|---|---|
| **Hybrid work** (first) | ☕ Lunch 12:30–13:30, Away · 🏢 On site while at Office, 07:00–18:00 on work days · 🏠 Working remotely 09:00–17:00 on work days · 🌙 Off work 17:00–09:00, DND · 🌴 Weekend on days off, DND |
| Office · Remote · Shifts · Focus | subsets of the above; Shifts has its own days and hours; Focus sets DND blocks |
| Sleep · Gym · Commute · Family time | 23:00–07:00 DND · at Gym, DND, at most 3 h · between Home and Office · evenings at Home |
| Classes | a weekly timetable, optionally at Campus |

A template rule whose place I haven't chosen (none of my places is named like it) shows "Choose a place": tapping it picks one of my places in the rule editor, or adds a place on the phone. Rules still without a place are left out on Save.

### UI (web and phone, one component per `nawah-unified-ui`)

- **Settings → Status section** (under my profile): a "Status rules" row below my custom status and the Online / Do not disturb switch, showing what is active ("🏢 On site · Hybrid work") or "Off".
- **Status rules page**: a now card (status, since, rule, next change) · Pause (1 hour / Today / Until I resume) · the list of groups with switches, drag to reorder, tap to open · Places · Add rules.
- **New rule set**: one list, no categories: search, "Start blank", then every template with what it holds. Tapping one opens my copy in the new set editor (Cancel / Save).
- **Rule editor**: When / Only / Set / Until rows, as in the mock-up.
- In the status picker, when a rule is active: "Set by Hybrid work. A status you pick now holds until the next rule starts."

## B · Places (phone)

- `apps/one` uses `One.Location` (One 3, no new dependency). `one.config.ts` gains `location.alwaysAndWhenInUse` and `location.background: true`, so this needs a new app build, not only an OTA (over-the-air) update.
- **The pin stays on the phone.** Coordinates and radius live in the device's storage, keyed by `placeId`. Another phone of mine lists the place by name with "Pin it on this phone"; until then, only the first phone reports it. Web lists places by name and can use them in rules, but can't pin one.
- Add a place: a map pin with the current location by default, a name and emoji, a radius of 100 / 200 / 500 m. Then the permission flow: When In Use first, then the "Always" upgrade, with a screen explaining why before each system prompt. If "Always" is refused, place rules work only while the app is open, and the Places page says so.
- `PlaceWatcher` (`apps/one/src/features/statusRules/`) reports `statusRules.placeEvent(placeId, "arrived" | "left", at, deviceId)` and nothing else. It uses `One.Location.startMonitoring` regions where the platform has them (iOS), and otherwise (Android in One 3.11, where region monitoring is "Not yet") a background `watchPosition` that decides inside/outside in JS with the place's radius plus 50 m of hysteresis on leaving. Android shows the location foreground-service notification while a place rule is on. When the app opens, it checks the current position once and resyncs every place's in/out state, which fixes missed events. The pins are in `One.Storage` under `nawah.places`, with a device id under `nawah.deviceId`.
- **Server**: `person_place_state(person_id, place_id, device_id, inside, at)`. A place counts as inside when the newest state from any of my devices says so. A state older than **12 h** is ignored, so a dead phone never leaves me "At the gym". `between` uses the `left` time of the first place.
- Store text: iOS `NSLocationAlwaysAndWhenInUseUsageDescription` and Android `ACCESS_BACKGROUND_LOCATION`, with the reason given ("Change your Nawah status when you arrive at or leave places you choose. Your location never leaves this phone.").

## Storage (`0036_status_rules`)

- `status_rule_groups` (`id`, `person_id`, `name`, `emoji`, `preset_id`, `enabled`, `position`, `rules jsonb`, `updated_at`). The rules are stored as JSON, decoded with the contract's `Schema` on read.
- `status_places` (`id`, `person_id`, `name`, `emoji`, `radius_m`, `position`).
- `person_place_state` (as above; primary key `person_id, place_id, device_id`).
- `person_status` gains `source` (`manual | rule`, default `manual`), `rule_id`, `hold_until_change` (bool), `manual_custom jsonb`, `manual_dnd`, `paused_until`, `next_change_at`, and `time_zone`.

## Tests

- **Engine**: midnight-crossing schedules, region work weeks, `only` windows, `between` with its timeout, stale place state, list-order priority, the manual hand-back at the next rule change, pause, DST (daylight saving time) changes in a zone that has them, and `nextChange` for each trigger.
- **Presence**: a timer fires a schedule edge, a sweeper wakes an entity after restart, `PresenceChanged` only on a real change, and others never receive `active`.
- **Contract**: `Status` and the `StatusRulesChanged` payload decode without the new keys.
- **Client**: every template builds valid groups for both work weeks; the Days row moves work days and days off together.
- **One app**: the geofence task handler with a fake location module; on the emulator, `adb emu geo fix` moves the phone in and out of Office and the status changes within 30 s.

## Acceptance

- [ ] Hybrid work from the templates on the phone, with Office pinned: arriving shows 🏢 On site, 12:30 shows ☕ Lunch, 17:00 shows 🌙 Off work and DND, with every device closed for the time steps.
- [ ] A manual "🎧 In a meeting" with no clear-after holds until the next rule starts, then the rule takes over.
- [ ] Another person sees the status with no sign that a rule set it; I see "via Hybrid work".
- [ ] Pause for 1 hour freezes my status and resumes on time.
- [ ] Sun–Thu is the default work week with a Saudi region, Mon–Fri with a US one.
- [ ] The server database has no coordinates anywhere.
- [ ] Refusing "Always" still lets place rules work while the app is open, with a note saying so.
- [ ] `bun run check` passes.

## Risks

- iOS may delay geofence events by minutes and drops them when the user force-quits the app. The resync on open and the 12 h staleness limit this.
- Android OEM battery savers can kill background tasks. Settings links to the battery-optimisation exemption when a place rule exists.
- Background location triggers store review on both stores; the reason text and the "only arrive / leave is sent" privacy note must match what the code does.

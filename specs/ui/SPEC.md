# The interface of `apps/one`

One interface for web, PWA, Android and iOS, that a first-time chat user can use without help. This file is the contract for
building it: the rules, the layout, the names of the tokens and components, and how a screen counts as done.

## 1. Rules

1. One component per job on every platform. A `*.web.tsx` / `*.native.tsx` / `*.android.tsx` / `*.ios.tsx` pair is allowed only
   where a platform API differs (camera, haptics, contenteditable), never for a different look or layout.
2. Layout follows the window's size (§2), never the device, the platform or the orientation.
3. Every action has a visible, labelled control. Hover, long press, right click, swipe, double tap and shortcuts are extras.
4. One main action per screen. What reverses offers Undo; what doesn't says what happens and asks once.
5. Errors say what went wrong and what to do, next to where it happened. Empty screens say what belongs here and start it.
6. Tokens only (§3): no colors, spacing, radii, type sizes, durations or springs written in a component.
7. Copy uses the vocabulary of `specs/v0/SPEC.md` §2, in English and Arabic, through `t()`. Plain words. "Do not disturb", never "Quiet".
8. Targets are 44 × 44 or larger. Text is 4.5:1, controls 3:1, on every theme and wallpaper. Focus is visible, 2 px.
9. Color is never the only signal: unread is also bold; muted has a crossed bell.
10. Logical CSS properties only. Arabic is checked with English.
11. No Material look.

## 2. Layout

`useLayout()` in `src/app/layout.ts` is the only place that reads the window's size. Test in this order:

| `size` | Test | Panes |
|---|---|---|
| `short` | height < 480 | one; two from 840 wide |
| `compact` | width < 600 | one |
| `medium` | < 840 | two from 640 wide, else one |
| `expanded` | < 1200 | two |
| `large` | < 1600 | two, and a side pane |
| `xlarge` | rest | chats, Rooms, conversation, side pane |

It returns `{ width, height, size, panes: 1 | 2 | 3, listWidth, sideWidth, fold: null | "book" | "tabletop", foldAt }`; `large` and
`xlarge` are 3. The rule itself is pure, in `layoutRule.ts`. The root carries `data-size` and `data-panes`, and `md:` / `max-md:` mean
panes side by side / one pane, not a width. One 3.11.1 reports no fold, so `fold` is null for now and unfolding is a resize.

- Three panes: **List** (tabs at its bottom), **Conversation**, **Side** (Thread, details, Members). List 304 (medium), 360 (short), 330
  (expanded), 350 (large, resizable 280–420), 340 (xlarge, plus Rooms 270). Side 360 (short 320).
- The conversation never drops under 400: first the side pane takes the list's place; under 840 it covers the conversation.
- With one pane, opening slides the next pane over the last; Back, the system's Back and a drag from the start edge undo it.
- What is open is in the address: the path names the conversation or page, `?thread=` and `?side=threads|pins|members` the side pane.
  So the browser's Back closes a pane, and a link opens it over the right one. `back()` always leads to the pane under this one.
- The list's button in the conversation's top bar closes the list to its strip of chat photos (with the tabs as icons, except in
  `short`); a tap on a photo opens that chat, and the button brings the list back.
- The side pane's width is set like the list's, by dragging the gap or with the arrow keys: from 320 to what leaves the
  conversation its 400. A pane tells what is in it whether it is on screen; a covered chat isn't read.
- A tap on the open tab brings its list to the top.
- Members stay open beside a Room where they fit next to the list (a choice kept on the device); elsewhere they open over it.
- A page asks `useShell()` for what is around it (`single`, `narrow`, `listShown`, `canDock`); it never measures the window.
- An open Group with several Rooms swaps the list for a strip of chat photos plus its Rooms (`xlarge` shows both lists).
- Messages and pages keep a column of 760 at most.
- Half open: `book` puts list and conversation on the two halves; `tabletop` puts the conversation above the hinge and the
  composer below. No control within 24 of the hinge.
- One shell on every platform. Panes stay mounted across sizes, so a resize, fold or unfold keeps the tab, Folder, filter, open
  conversation and Thread, scroll position (anchored to the first visible message), unsent text, reply or edit, and focus.

## 3. Tokens (`packages/ui/src/tokens.css`, typed in `tokens.ts`)

Colors: those that exist, plus `--bubble`, `--bubble-ink`, `--pane`, `--field`, `--stage`, `--stage-ink`, `--stage-ctl`, `--stage-hint` (media viewer, stories),
`--accent-text` (the accent as text or icon: computed until it has 4.5:1 on every surface), `--danger-fill` and
`--danger-fill-ink` (solid confirm button), `--control` (lines of an unchecked control), `--on-color` (white on a color that is not
the theme's: a photo's initials, a switch's knob) and `--scrim` (dims the app behind a sheet). `--accent` is for fills and borders only. Measured values: `specs/ui/contrast.md`.

| Group | Names |
|---|---|
| Space | `--space-1` 4 · `-2` 8 · `-3` 12 · `-4` 16 · `-5` 20 · `-6` 24 · `-8` 32 · `-10` 40 |
| Half steps | `--space-0_5` 2 · `-1_5` 6 · `-2_5` 10 · `-3_5` 14 (`p-1.5`, `gap-0.5`) |
| Size | `--hit` 44 · `--row` 72 (66 with two panes, 52 short) · `--photo` 52 (46, 40) · `--bar` 56 (48 short) · `--column` 760 |
| Type | `--type-page` 26 · `--type-title` 20 · `--type-name` 16 · `--type-body` 16.5 (15.5 with two panes) · `--type-sub` 15 · `--type-meta` 13 · `--type-tiny` 12 |
| Radius | `--round-pill` 999 · `--round-card` 22 · `--round-sheet` 28 · `--round-bubble` 20 · `--round-control` 14 · `--round-tight` 7 |
| Motion | `--spring-snappy`, `--spring-snappy-time`, `--spring-smooth`, `--spring-smooth-time`, `--fade-time` 120 ms |

Type is in rem and follows the reader's text size, up to 200%; space and control sizes are in px, so a phone keeps its width
for the words. Tailwind reads them: `p-3`, `text-name`, `rounded-card`, `h-hit`. Raw Tailwind palette classes, `text-[…]`, `rounded-[…]`, hex
values and `ms` numbers in `apps/one/src` fail `bun run lint` (`scripts/tokens-check.ts`), as do a padding, margin or gap off the
scale, `text-xs`/`sm` and `rounded-md`/`lg`/`xl`. What stays is in `scripts/tokens-allowed.json`, each file with how many and why.

Half steps are for the inside of one control: 2 between two lines that are one thing (a name and its status), 6 between an icon
and its word, 10 and 14 as the padding of a chip, capsule or row whose height comes from its text. Between blocks, and around a
page, card or sheet, use the whole steps.

`--shadow-pane` is the shadow of a side pane that slides over the conversation. Native's dark colors are `darkVars` in
`tokens.ts`, which `tokens.test.ts` keeps equal to the dark block of `tokens.css`.

## 4. Motion (`apps/one/src/motion/`)

| | `snappy` | `smooth` |
|---|---|---|
| Use | press, menu, toggle, reaction, reply swipe, anything flicked | panes, sheets, media, folding |
| Stiffness / damping / mass | 987 / 53.4 / 1 | 247 / 31.4 / 1 |

- `spring(value, to, token, velocity?)` is the only way to start one: it takes the value's own velocity when it is moving and the
  finger's when released. No bare `Values.spring` elsewhere.
- Everything that moves can be grabbed: stop it on touch, follow the finger 1:1 from where it is, hand its speed over on release.
- `bounce` is a third use of `snappy` with more bounce, for reactions only.
- Reduced motion (the setting, live): `spring()` jumps and the element fades for `--fade-time`. Following a finger stays.
- Haptics through `haptic("select" | "success" | "warning")`, native only, off with one setting.
- Android runs JavaScript on the UI thread: a long task stops every animation. No task over 8 ms while something moves; heavy
  work starts after the movement or in pieces.
- `One.Zoom` and view transitions do nothing on Android: shared elements measure both boxes and move a copy in an overlay.

## 5. Components (`apps/one/src/ui/`)

`Button` (main, plain, danger), `IconButton` (needs a label), `Row`, `RowGroup`, `Section`, `Switch`, `Choice` (one of many),
`Check`, `Segmented`, `Chip`, `Field`, `SearchPill`, `Photo` (person, Group, Bot; ring; presence), `Badge`, `BotTag`, `PageHeader`,
`Capsule` (the floating glass header), `Sheet` (a bottom sheet with one pane, a popover or centred card otherwise), `Menu`, `Confirm`,
`Toast` (with Undo), `Empty`, `Skeleton`, `Failed`. The `/kit` page shows each in every state, theme, direction and size.

A sheet, menu or dialog moves focus in, keeps it, closes on Escape and system Back, and gives focus back.

## 6. Screens

`specs/ui/mock/` is the approved design: a clickable prototype (`prototype.html`) and its sources. A screen matches it at every size, in
both themes and both directions. What the app does today is listed in `specs/ui/parity.jsonl`; nothing on it may be lost.

## 7. Done means

- `bun run check` passes.
- Captured at every `size`, light, dark and Arabic, and in each state it can reach; every capture opened; side by side with the mockup.
- Usable with the keyboard alone; names for a screen reader; axe (WCAG 2.2 AA) clean of serious and critical.
- Checked on the Android release build; what moves is recorded there and on the web.
- 10,000 messages scroll without dropped frames: long lists render only what is near the screen.

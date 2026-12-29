# Porting apps/web to apps/one

> The port is done: `apps/web` (Effect UI) and `apps/mobile` (Expo) were removed, and `apps/one` is the only client. Their source is in git history before this note; the `apps/web/...` paths below and in source comments point there.

`apps/one` is the Nawah client rebuilt on One 3 (React, HTML and Tailwind on its own native engine; https://onestack.dev). It replaces `apps/web` feature for feature, on the web and as an Android/iOS app. The look matches `apps/web` (same Tailwind classes, same tokens); on native, navigation is native (stack push/pop, bottom tabs, sheets), everything else looks like the web.

## Source of truth

- Behaviour and copy: `apps/web/src/**` (Effect UI views; `h.div.class("...")` becomes `<div className="...">`). Port every feature of the file you own: states, empty/error/loading, menus, keyboard shortcuts, RTL.
- Baseline screenshots of the old web: `~/work/nawah-one/baseline/` (`INDEX.md` lists each screen and how to reach it).
- Product vocabulary: `specs/v0/SPEC.md` §2.

## Layout

```
apps/one/
  routes/                  file routes (One router). They only say that an address exists; src/app/pages.tsx draws it.
  src/session/             session.ts (copied from apps/mobile bridge) + provider.tsx (useSession, useSessionState)
  src/app/                 the shell (below), app-wide UI state (ui.ts), navigation (nav.ts)
  src/ui/                  the shadcn kit: Button, Input, Dialog, Menu, Avatar, Icon, ... (one file per component)
  src/features/<feature>/  screens and parts, mirroring apps/web/src/features/<feature>
  src/i18n.ts              copied from apps/web/src/i18n.ts (t, webEn, webAr)
  src/styles/app.css       Tailwind + @nawah/ui tokens
```

Imports: `@nawah/client`, `@nawah/contracts`, `@nawah/ui/names`, `@nawah/ui/theme`, `@nawah/ui/i18n`, `@nawah/ui/tokens.css`, and other `@nawah/ui/<file>` subpaths that don't import `effect/ui`. Never import `@nawah/ui` (root) or anything from `effect/ui`: those are the old Effect UI views and DOM-only.

## Rules

- React 19 function components, `.tsx`. Tailwind classes copied from the web view (keep `var(--token)` colors).
- Shared files must pass `one check` for every target. Browser-only code (`document`, `window`, `navigator`, hover-only behaviour, contenteditable) goes in `*.web.tsx`; native-only in `*.native.tsx` (or `*.android.tsx`/`*.ios.tsx`), imported without the suffix.
- Overlays (sheets, menus, context menus, selects, confirms, popovers, toasts) come from `src/ui/`, one look on every platform. Never call one/ui's own from a feature.
- Never import React Native (`View`, `Text`, ...), Radix, or `react-dom` in shared files.
- Data: `useSessionState()` for the store, `useSession().call(tag, payload)` for RPCs (Promise), `session.update(f)` for local changes. Selectors from `@nawah/client` (`homeRowTitle`, `presenceOf`, ...). Port logic from `apps/web/src/app/commands.ts`/`App.ts` into hooks next to the screen that needs it.
- Strings through `t(...)` from `src/i18n.ts`; RTL via logical classes (`ps-`, `me-`, `start-`, `text-start`).
- Smallest change that fully ports the feature (ponytail skill, full level). No new dependencies beyond pure-JS ones (`clsx`, `tailwind-merge`, `class-variance-authority`) without a reason.

## The shell (src/app)

One shell for the web, Android and iOS (`Shell.tsx`; the contract is `specs/ui/SPEC.md` §2). Four panes stay mounted: list, Rooms, page, side.

| File | What |
|---|---|
| `layoutRule.ts`, `layout.ts` | the size rule, and `useLayout()` / `useMobile()` over the real window |
| `panes.ts` | what an address opens (`wantOf`) and where each pane stands (`placePanes`); pure, tested |
| `route.ts`, `nav.ts`, `trail.ts` | addresses, going places, where Back leads |
| `pages.tsx` | the page of every route |
| `usePaneMotion.ts`, `Pane.tsx` | the slide, the drag from the edge, one pane's box |
| `shell.css` | `md:` / `max-md:` by panes, the cards, the strip of photos |

A new screen:

1. Add its address to `route.ts`, a route file like the others, and its page to `pages.tsx`. Its `key` stays the same while it is the same page.
2. Fill the box it is given (`flex min-h-0 flex-1 flex-col`). The shell has the wallpaper, the card and the system bars; no `h-screen`, no `env(safe-area-inset-*)`.
3. Bring a top bar with `<BackPill />` first: Back with one pane, the list's button beside the list. Back is `back()`; never `router.back()`, and `replace()` of `nav.ts`, never `router.replace()`.
4. Ask `useShell()` or `useMobile()`, never the window. Same elements at every size, with classes that change: a different tree loses focus, scroll and text when the window folds.
5. Open something beside the page with `openSide()` / `openThread()`, and draw it in the side pane (`Shell.tsx`).
6. What marks something read asks `useVisible()`: it is false under another pane, too.
7. Keep the first draw light. With one pane it is drawn while the slide lands, on the thread that moves it on Android.

## Commands (from apps/one)

```bash
export PATH=$HOME/.local/bin:$PATH ANDROID_HOME=$HOME/android-sdk ANDROID_SDK_ROOT=$HOME/android-sdk
one check                       # all targets; fix every error in files you own
one check --target android
one dev --port <your port>      # web, with ?fake=1 for the in-memory backend
bun run test                    # One's tests headless and in Chromium, then tests/browser: the real app under mouse, keys and resizes
scripts/android-build.sh   # build (if sources changed) and install on emulator-5554, under a lock; screens and screenshots via T3 device tools
```

One's docs for this version: `apps/one/.one/docs/` (start at `README.md`, `app-model.md`, `components-Stack.md`, `styling-reference.md`). The `one` skill and `one mcp` have the same.

## Known facts (from the spike)

- `web.defaultRenderMode` is `spa`: the app is client-only like the old web.
- Effect, `@nawah/client` and `@nawah/client/fake` run on Android (JavaScriptCore); WebSocket, fetch, localStorage are portable globals.
- Tailwind v4 classes with token colors, radius, shadow, truncate, flex, rounded-full render natively.
- The emulator is `emulator-5554` (x86_64). Never install on the `10.53.53.53:*` devices (the owner's real phones).

## Android look and feel

- Glass over the wallpaper: CSS `backdrop-filter` doesn't blur on Android, so tokens.css makes `.glass` solid there. A capsule over scrolling content takes `data-glass` (native.css clears its solid fill) and a `<GlassFill />` child (`src/ui/GlassFill.tsx`: One's `UI.Blur` plus a veil). The message list runs under the top bar and composer with spacers and a `UI.EdgeFade` (`Scroller.tsx`).
- Fonts: Inter (Latin) + IBM Plex Sans Arabic, bundled as TTF in `src/assets/fonts` (emoji codepoints stripped so Android falls back to colour emoji) and loaded from `src/styles/native.css`; the web loads the same pair from @fontsource.
- With one pane Tailwind's `text-xs/sm/base` are 13/15/17px (app.css) and list rows 72px with a 54px photo (`.side-row`, `useRowAvatar`), bubbles 16.5px. `max-md:` is one pane.
- CSS sizes ignore the system's text size on Android: `appearance.ts` multiplies the type tokens and `text-xs/sm/base` by it (`device.android.ts`). A size in brackets (`text-[15px]`) stays small.
- Messages swipe toward the start to reply, further for a column of actions (upward: a list row draws over earlier rows only), and a double tap reacts (`message/useSwipe.tsx`). Quotes in bubbles use `QuoteFrame`. To fill a bubble that sizes to its content, use `align-self: stretch` (inline style), not `w-full`: Android resolves that percentage as auto, and a `<button>` keeps its content width, so a clear button sits over a `div`. Tints are a separate layer with `opacity`, not `color-mix` on `currentColor`.
- Check UI on a release build (`scripts/android-build.sh`): `one dev --target android` hot reload drops some Tailwind classes and rounded corners.

## iPhone and iPad

- **The tab bar is the system's on an iPhone** (the owner's choice; everything else looks the same everywhere). `TabBar.ios.tsx` draws
  `iOS.TabView` as a strip over the list pane with empty pages: the lists stay mounted under the glass. What the tabs are, count
  and do is `useTabs` in `TabBar.tsx`, for both bars. Beside the list (iPad, a wide window) it is ours.
- A new tab icon goes into `native/ios/Tabs.xcassets` as `tab-<icon>` (24 × 24 paths of `iconPaths`, template); `-new` is the same
  with the red dot, which the system can't draw. A new list in the list pane ends with `<UnderTabs />`, or its last row stays
  under the bar.
- **One draws the children of a plain box beside it** (iOS), so `aria-hidden`, or an order of layers, on the box reaches nothing in
  it. `OWN_VIEW` gives it a view; `outOfReach()` is `inert` with it.
- **A line is cut as deep as the first font goes** (iOS): the Arabic font is first there, and its files hold Arabic alone.
- **The keyboard lies over the window** (iOS): `KeyboardRoom` at the end of a column makes the room.
- A `radiogroup` is one thing to VoiceOver (`RADIOS`), and `position: fixed` leaves its layer (`SCREEN`).
- Typed text and the caret stand where the keyboard's language puts them (iOS): `dir` and `text-align` on a field do nothing, so
  `useFieldDirection` (`device.ios.ts`) tells the system's own field as it gets the focus.
- The status bar's color follows the look by itself, except from dark to light while the app is open: `useWindowColor` there.

## Limits of One 3.11.1, and what the kit does about them

- **A scroller is a picture to TalkBack** (Android). One draws a scroller's content into one view when nothing in it is native, and a screen reader finds no rows there. A text field in it keeps it live; else put `<KeepLive />` (`src/ui`) inside the scroller. Every overlay has it; a page with its own `overflow-y-auto` needs it too. Check with `adb shell uiautomator dump --compressed` (close agent-device first): what isn't in there, TalkBack can't reach.
- **`flex-1` in a box as tall as its content is 0 tall** (Android): its basis is 0, where a browser falls back to the content. Use `flex-auto`.
  A row that is `flex-1` in a column counts as its `min-h`, and a card with `overflow-hidden` cuts the last rows (`Row`).
- **A native list takes swipes through what covers it** (Android): a page over a long list, or a sheet, doesn't scroll until
  that list is at its end. A covered pane waits beside the screen (`Pane.tsx`); a long list on a page is `PageList`
  (`src/ui`), not `UI.VirtualList`.
- **A field's placeholder is read in the place of its `<label>`** (Android): give it an `aria-label` too (`Field` does).
- **The system's Back closes the app where the shell isn't drawn**: a page with its own Back takes it with `usePageBack`.
- **An inline `<bdi dir="ltr">` does nothing** (Android): "@ali" reads "ali@" on an Arabic page. Wrap the words in `iso()`.
- **`:root` matches nothing natively**: app.css's rule for `dir="auto"` text on an Arabic page has its twin in native.css.
- **A placeholder's color is the system's** (Android): on the black stage `StageHint` draws the hint.
- **`One.Updates.reload()` rejects in a build without an update server**: `restart()` (`src/app/restart`) starts the app again.
- **TalkBack reads a `VirtualList`'s `footer` before its rows** (Android): `PageList` makes its `end` the last row; `footer` is for space alone. A list inside a sheet stays `UI.VirtualList`.
- **A box that shrinks to its text, in a box that does too, gets the height of the text on one line** (Android), and what
  comes after it lies outside. Around one bubble the boxes stretch (`hug` in `MessageRow.tsx`); on phones the time has a
  line of its own unless the message is short (`Text`).
- **A list goes to a row by the heights it has guessed** (Android) and measures them after: standing still is not arriving
  (`Scroller.tsx` checks where the row is).
- **A blur costs all that lies behind it, and the blurs in that again** (Android). One in every day line and notice made a frame 130 ms
  and not 40, and a second with a Thread beside the Room. A small line on the wallpaper is `<GlassFill line />`: a denser veil,
  no blur. Look with `atrace gfx`: a long `prepareTree` on RenderThread.
- **A line of two directions is cut wrong** (Android): "2 replies · <an Arabic title>" lost letters where they meet. `<Parts>` gives each
  part a box of its own. `<bdi>` does nothing: `apart()` puts the marks into a name inside a sentence.
- **TalkBack walks a line from the side the window starts at**, the phone's language: `useWindowDirection` tells it the app's.
- **A list under another pane doesn't follow its end** (Android) when its width changes: `stayAtEnd` in `Scroller.tsx`.
- **A window that gets another density is thrown away and built again** (Android): One's manifest doesn't name `density` among its
  `configChanges`. A foldable whose screens differ in it pays that as it unfolds; an app can't set it.
- **`overscan` counts screens** (Android), and every row it keeps is laid out again when the window folds or turns, and moved in
  every frame of a scroll. `PageList` keeps one screen there, whatever a page asks for.
- **A window that folds gives the rows their new width a frame before the list holds its place** (Android), and nothing can be
  measured in between: `Scroller.tsx` draws that frame without its messages.
- **A touch counts only inside the box a control stands in** (Android): what hangs over it by a negative margin is seen there but not
  pressed, and TalkBack gets the smaller box. Make the parent reach as far (`-me-1 pe-1`).
- **A text field keeps a press to itself** (Android): no `onClick`, no gesture on it or around it. `FindField` lays a button over it.
- **An empty field's hint stands on the side of its first letter** (Android): `hintOf` (`src/ui/hint.ts`).
- **Words over several lines are one box** (Android): a border under them runs along the last line's whole width. Underline them.
  A span that may not break stands on a line of its own.
- **A round border with one side of another color has gaps** (Android): draw the ring as an SVG.
- **A scroller that One draws itself is drawn in every frame of whatever moves** (Android), on the UI thread, also under another
  page. The stories and folders of the chat list took more than half of that thread's median frame while a chat over them was scrolled.
  `<KeepLive />` ends that too; `ScrollRow` has it. To find one: `adb shell dumpsys activity <app>` lists a `PeachDrawnSurface`.
- **A box as wide as its words may be a pixel too narrow** (Android) once it stands on whole pixels, and "…" takes the last word. A
  pixel after the words helps (`.parts`), but on every line it costs a scroll 5%: only where it is seen.
- **`opacity` on words is a layer each** (Android): a screen of messages had thirty. Fainter words are a color (`.talk-small`).
- **What a row holds and hides is built with it** (Android), and building rows is most of a scroll: a closed menu, the swipe mark
  and the buttons for a pointer were 22% of the UI thread's time. They are built when they are asked for.
- **One calls every scroll the app's own** (Android): `userInitiated` is always false and no drag is told. `PageList` corrects it: the
  list has taken the finger (`pointercancel`), and moves by hand until it rests or the app scrolls (`src/ui/hand.ts`). A list that isn't
  a `PageList` has to do the same.
- **A row over what is read that gets another height moves everything for one frame** (Android), before the list scrolls back. Give
  what loads late its place from the start (a sticker, a card); a `<span>` with a width and height has none natively without `block`.
  What is left comes with rows that are measured for the first time: the guess for the others is the average of the measured ones,
  so each one moves them all. `measurement="exact"` ends that, but it measures through a fling too: 15 slow frames in place of 3.
- **Rows that come on top in the middle of a fling throw the reader up** by hundreds of messages (Android): the fling goes on from the
  place it had. `Scroller.tsx` shows a page of older messages once the list stands still. To check it, fling through a chat of
  10,000 from its end and compare the numbers on screen: a fling passes about 30.
- **The first chat after a start has a frame of 200 to 400 ms on the emulator**: the phone's own drawing (Skia) builds some 13 programs for
  the glass, the fade and the bubbles. Drawing them ahead in idle time held the list for as long and left most of it. A phone should
  keep them on disk after the first time; the emulator keeps none, for any app.
- **A row added at the end of a list that stands there is drawn below its edge for one frame** (Android), then the list jumps up to
  it. `scrollToEnd` in a layout effect, a microtask or the next frame doesn't help. To see it: `UI.VirtualList` with `followEnd`
  and enough rows to scroll, add one from a timer, and film it at 60 frames a second.
- **A text field may keep its text when its `value` becomes empty** (Android with TalkBack on): `value` says it is empty, the phone's
  own field doesn't. `composer/emptied.android.ts` looks at that one.
- **A touch beside a small control does nothing** (Android), and a child reaches no further than its parent's box: what looks
  smaller than 44 needs a box of 44 around it, and a parent as high.
- **Inline SVG is drawn into a new bitmap in every frame of anything that moves** (Android). An icon is nothing; the
  wallpaper's tiles were 250 MB a frame. What is large or repeated is an `<img>` with the SVG as a data URL (hex colors: `hsl()`
  is black there). Look with `atrace gfx view`: "Texture upload" in every frame.
- **`onContextMenu` ends a long press** (Android): the system's own event cancels the gesture. Web only.
- **A gesture's ref must keep its identity.** An inline `ref={(el) => …}` is new on every render and detaches the gesture under the finger. Two refs on one element: `useRefs` (`src/motion`).
- **The web's `Portal` moves every open portal when one closes**, and what moves loses the focus. Overlays use `src/ui/Layer.web.tsx`.
- **`UI.Focus` moves the keyboard's focus, not TalkBack's** (Android). `src/ui/readerFocus.android.ts` remembers what TalkBack is on as an overlay opens and goes back there when it closes. It needs Android 14: before that an app can't ask where TalkBack is, and it starts again at the top of the page.
- **Every call into `one/android` holds references that are freed much later.** Walking the views in a loop runs out of them (51,200) and ends the app: use the calls that search in one go.
- TalkBack only reacts to the emulator's own touches (`adb emu event mouse`); `adb shell input tap` goes past it.
- **On the web a gesture misses a press in the first moments of a cold load**: One's recognizer starts after the page shows. The next press works.
- `inert` and `aria-hidden` do hide from TalkBack: `PageBehind` in the native root does it for the page under an overlay.
- Two files whose names differ only in case don't resolve.

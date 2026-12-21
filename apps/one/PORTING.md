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
  routes/                  file routes (One router). Thin: import the screen from src/features.
  src/session/             session.ts (copied from apps/mobile bridge) + provider.tsx (useSession, useSessionState)
  src/app/                 app-wide UI state (ui.ts), navigation helpers (nav.ts), platform flags
  src/ui/                  the shadcn kit: Button, Input, Dialog, Menu, Avatar, Icon, ... (one file per component)
  src/features/<feature>/  screens and parts, mirroring apps/web/src/features/<feature>
  src/i18n.ts              copied from apps/web/src/i18n.ts (t, webEn, webAr)
  src/styles/app.css       Tailwind + @nawah/ui tokens
```

Imports: `@nawah/client`, `@nawah/contracts`, `@nawah/ui/names`, `@nawah/ui/theme`, `@nawah/ui/i18n`, `@nawah/ui/tokens.css`, and other `@nawah/ui/<file>` subpaths that don't import `effect/ui`. Never import `@nawah/ui` (root) or anything from `effect/ui`: those are the old Effect UI views and DOM-only.

## Rules

- React 19 function components, `.tsx`. Tailwind classes copied from the web view (keep `var(--token)` colors).
- Shared files must pass `one check` for every target. Browser-only code (`document`, `window`, `navigator`, hover-only behaviour, contenteditable) goes in `*.web.tsx`; native-only in `*.native.tsx` (or `*.android.tsx`/`*.ios.tsx`), imported without the suffix.
- Overlays (dialogs, sheets, menus, context menus, selects, popovers, tooltips, toasts) use `one/ui` through the wrappers in `src/ui/`; they present natively on Android/iOS and as DOM on the web.
- Android exception: menus, context menus, selects and `AlertDialog` are drawn by the kit (`src/ui/*.android.tsx`, `Floating.android.tsx`), not one/ui's Material popups. They portal into the root `OverlayHost`, or a sheet's `OverlayScope` (a sheet is its own native window). Never call one/ui's `Menu`/`ContextMenu`/`Select`/`AlertDialog` directly from a feature.
- Never import React Native (`View`, `Text`, ...), Radix, or `react-dom` in shared files.
- Data: `useSessionState()` for the store, `useSession().call(tag, payload)` for RPCs (Promise), `session.update(f)` for local changes. Selectors from `@nawah/client` (`homeRowTitle`, `presenceOf`, ...). Port logic from `apps/web/src/app/commands.ts`/`App.ts` into hooks next to the screen that needs it.
- Strings through `t(...)` from `src/i18n.ts`; RTL via logical classes (`ps-`, `me-`, `start-`, `text-start`).
- Smallest change that fully ports the feature (ponytail skill, full level). No new dependencies beyond pure-JS ones (`clsx`, `tailwind-merge`, `class-variance-authority`) without a reason.

## Commands (from apps/one)

```bash
export PATH=$HOME/.local/bin:$PATH ANDROID_HOME=$HOME/android-sdk ANDROID_SDK_ROOT=$HOME/android-sdk
one check                       # all targets; fix every error in files you own
one check --target android
one dev --port <your port>      # web, with ?fake=1 for the in-memory backend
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
- Phone sizes follow Telegram/WhatsApp: below 768px Tailwind's `text-xs/sm/base` are 13/15/17px (app.css), list rows are 72px with a 54px photo (`.side-row`, `useRowAvatar`), bubbles 16.5px. Use `max-md:` for phone-only sizes.
- The four tabs share `TabHeader`. Android hides the Material tab bar for `FloatingTabs` (a glass icon pill plus the tab's action as a round button); tab lists pad by `TAB_CLEARANCE`. Long-press menus blur and dim the screen (`Floating.android.tsx`); messages swipe toward the start to reply, further for a column of actions (upward: a list row draws over earlier rows only), and a double tap reacts (`SwipeReply.tsx`); the long-press menu lifts the pressed message over the blur (`ContextMenu` `lift`). Quotes in bubbles use `QuoteFrame`. To fill a bubble that sizes to its content, use `align-self: stretch` (inline style), not `w-full`: Android resolves that percentage as auto, and a `<button>` keeps its content width, so a clear button sits over a `div`. Tints are a separate layer with `opacity`, not `color-mix` on `currentColor`.
- Check UI on a release build (`scripts/android-build.sh`): `one dev --target android` hot reload drops some Tailwind classes and rounded corners.

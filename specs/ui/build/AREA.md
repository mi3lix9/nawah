# Rebuilding one area of `apps/one`

You rebuild one area of the interface and hand back a branch that becomes one pull request. You are a delegated helper: do it
yourself, start no helpers. You have your own checkout, on a branch from `feat/one-ui-foundation`.

## Read first

1. `CLAUDE.md`, `specs/ui/SPEC.md` (the contract; §7 is what done means), `apps/one/PORTING.md` (the shell, the renderer's limits).
2. `specs/ui/mock/README.md`: every screen of the approved design, its address and what it replaces. Open
   `specs/ui/mock/prototype.html` in a browser and click through your area; photograph its screens to compare with yours.
3. `apps/one/src/ui` (`/kit` shows them), `src/motion`, `src/app/layout.ts`, `panes.ts`, `pages.tsx`.
4. `specs/ui/build/issues.jsonl`: the 192 findings in the old app (`topic`: 1 navigation, 2 chat list, 3 conversation, 4 composer,
   5 Threads, 6 search, 7 media, 8 notifications, 9 settings, 10 onboarding). `specs/ui/parity.jsonl`: all the app does today.
5. `specs/ui/build/decisions.md`: what is decided, and what was left for each area.

## Rules

- The screen matches the prototype at every size, in both themes and directions. Where the prototype and the contract
  disagree, the contract wins; say so in your report.
- **From scratch, not patched:** write the views new on the shared components; keep the logic that works (selectors, calls,
  hooks, `packages/client`). Delete what you replace: no dead code, no old copy beside the new one.
- **Nothing is lost:** every parity row of your area works. Add `"now":"file:line"` to each of your rows in `specs/ui/parity.jsonl`.
- **No control that does nothing.** What needs a server call this branch doesn't have is left out; list it in your report.
- Touch the files of your area. Another area's file only when it can't be avoided, as small as possible, and listed in your report.
  Shared files (`packages/ui/src/i18n.ts`, `messages.ts`, `apps/one/src/app/pages.tsx`, `route.ts`): add at the end of your own block.
- `src/ui/Surface*`, `Sheet`, `Menu`, `ContextMenu` are being fixed for Android right now by someone else: don't edit them, report
  what you need. Other small changes in `src/ui`, `src/motion` or the shell are fine when they keep every other use working; list them.
- Tokens only; run `bun apps/one/scripts/tokens-check.ts --update` at the end: your files should be at zero.
- One file for every platform; `.web` / `.native` only for an API that differs.
- Long lists render only what is near the screen. No task over 8 ms while something moves (Android runs JavaScript on the UI thread).
- Everything that moves uses `spring()`, can be grabbed, and only fades under reduced motion. Haptics through `haptic()`.
- English and Arabic together, plain words, SPEC v0 §2 vocabulary, "Do not disturb".
- Fix the findings of your area and list each id with what you did. Bugs you meet outside it: report them.

## Check

- Test first for logic and for every bug you fix. `bun run lint`, `bun run typecheck`, the tests of `apps/one` and of any package you
  touch; at the end `bun run check`, with its real exit code (not that of a pipe).
- In a real browser with fake data (`?fake=1`; add what your states need to `packages/client/src/fake`): every screen, sheet, dialog
  and menu of your area × empty, loading, error, offline, one item, 1,000+ items, long text, permission denied, signed out where it
  applies × 320, 390, 844×390, 700, 1024, 1440, 1920 × light, dark, Arabic, reduced motion. An impossible cell is `n/a` with its reason.
  **Open every picture**; one nobody looked at does not count. Fix, capture again. With `qa-browser`: one width per `shots` plan.
- Side by side with the prototype for each screen at 390 and 1440.
- Keyboard only through every flow of your area; names and roles; axe (WCAG 2.2 AA): 0 serious or critical; targets 44 px.
- Record each flow and each movement of your area on the web, and look at the frames.
- Android, last and only when the rest is done: release build on the emulator (PORTING.md). One emulator per machine: take the lock
  `mkdir /tmp/nawah-emulator.lock`, remove it when done, at most 40 minutes. Only `emulator-*` devices, never a real phone.
- Keep evidence outside the repo, in `~/work/one-rebuild/<area>/`: `inventory.jsonl` (`{"screen","kind":"route|sheet|dialog|menu|panel",
  "file","how"}`), `grid.jsonl` (`{"screen","state","size","platform","capture","reviewed":true,"verdict":"ok|issue ids|n/a","why"}`),
  `captures/`, `compare/`, `videos/`, `before-after/<id>`, `PROGRESS.md`. Never commit captures: the repo is public.
- The machine is shared: one heavy command at a time; stop your servers and browsers when done.

## Hand back

Commit and push your branch often, so nothing is lost. At the end read your whole diff once and simplify it, then commit (style of the
repo, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`) and push. Plain pushes, only your branch, no pull request.
Return: branch and commit; what a person notices, in five lines; findings fixed (ids) and left (ids, why); parity rows that
don't work and why; changes outside your files; check results; what is not verified; where your captures and videos are.

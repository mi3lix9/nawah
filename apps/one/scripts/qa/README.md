# Looking at every screen

`inventory.jsonl` has a line for each route, pane, sheet, dialog, menu, popover and viewer: how to open it with fake data, its
states, and what it is in the code (`code`). A new sheet needs a line, or `bun test scripts/qa` fails.

```sh
one build --outdir ~/.cache/qa && one serve --outdir ~/.cache/qa --port 4470   # in apps/one; the scan wants a built app
bun scripts/qa/inventory.ts                                   # is the list what the code has?
bun scripts/qa/scan.ts --out ~/qa --area feed --size 390      # opens, checks and photographs (all areas, sizes and modes without)
bun scripts/qa/scan.ts --out ~/qa --mode large                # the same with text at 200%, at 320 and 390
bun scripts/qa/probe.ts "/settings > Set a status" 390 ar     # one screen: what can be pressed there, and a picture
```

The scan checks axe (WCAG 2.2 AA, serious and critical), targets under 44 × 44 (as far as a press reaches), sideways scrolling,
text cut off without "…", the focus going into an overlay and back, Escape, and console errors. It appends a line a cell to
`<out>/grid.jsonl` and goes on where it stopped. The steps of `how` are described in `steps.ts`, the data they need in `seeds.ts`.
Pictures stay out of the repo.

Smaller than 44 × 44 on purpose, because they stand inside a sentence (WCAG 2.5.8, the inline exception): @mentions, links and
`#rooms` in a message; the names and the quoted words in a notice ("Ali pinned “…”"). A sticker among words reaches 44 where
there is room, and less beside another sticker or a reaction. A name over a message isn't in a sentence: it reaches 44.

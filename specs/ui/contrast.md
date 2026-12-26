# Contrast: every failing pair and the value that fixes it

axe-core 4.14.1, WCAG 2.0 to 2.2 A and AA tags, on the 12 core entries and the 51 of area 10, light and dark (252 scans).
Text needs 4.5:1, controls 3:1.

**Glass over the wallpaper:** axe cannot read a gradient or a blur, so each screen was scanned twice with the wallpaper replaced
by one solid color: its darkest, then its lightest, after the glass's own `saturate(1.6)`.
Light: `#74be96` and `#e1e6ba`. Dark: `#0a1728` and `#122232`.

**Proof:** the same scans with the values below: **0 contrast failures** in both themes

## Token values

| Token | Light now | Light new | Dark now | Dark new | Why |
|---|---|---|---|---|---|
| `--accent` | `#2a77c5` | keep | `#64b5ef` | keep | As a fill it passes: white on it is 4.62 |
| `--accent-text` (new) | | `#2364a5` | | `var(--accent)` | Accent used as text or as an icon beside text |
| `--mention` | `#2a77c5` | `#2364a5` | `#64b5ef` | keep | Same job |
| `--muted` | `#66666e` | `#62626a` | `#a1a1aa` | keep | Search pill |
| `--warn` | `#b45309` | `#a64c08` | `#f59e0b` | keep | "Approval" in the list |
| `--danger` (text) | `#dc2626` | `#b72020` | `#f87171` | `#f98080` | Red text on gray or glass |
| `--danger-fill` (new) | | `#dc2626` | | `#dc2626` | Solid confirm button, white text: 4.83. White on today's dark `--danger` is 2.77 |
| `--control` (new) | | `#8a8a8c` | | `#6f6f75` | Lines of checkboxes and switches that are off. `#69696f` had 2.78 on others' bubbles (`#1c2733`), where a poll draws them |

In code: replace `color: var(--accent)` with `var(--accent-text)`; leave `background` and `border` alone.
The accent can be changed by the person's theme, so `--accent-text` must be computed: darken the accent until it has
4.5:1 on the worst surface below. A fixed value only fixes the default theme. `themeTokens` does the same for `--muted`,
`--warn`, `--danger` and `--control`: the values above are where it starts, and Classic's.

## Failing pairs, light

| Text | On | Where | Now | New |
|---|---|---|---|---|
| accent `#2a77c5` | `#d6e3dc` gray bar over the darkest part | Quiet bar "End" | 3.49 | 4.62 or more |
| accent | `#d9e7f5` `--selected` | Time in the open row | 3.67 | passes |
| accent | `#dce9e2`, `#eff0e8` | Group details buttons | 3.69, 4.02 | passes |
| accent | `#e8e9e2` | Quiet bar, lightest part | 3.78 | passes |
| accent | `#dbf0dc` quote in my bubble | Quoted name | 3.85 | 15.70 (bubble ink, below) |
| accent | `#deefe6`, `#f8f9ee` glass | "2 new messages" (C27), "Pinned", header links | 3.87, 4.35 | passes |
| accent | `#e6f3ec`, `#fafbf3` list | Selected tab, times (SH-09) | 4.04, 4.43 | passes |
| accent | `#eaf1f9` `--accent-soft` | Search highlight (SH-09) | 4.06 | passes |
| accent | `#f4f4f4` sheet group | "Add" | 4.20 | passes |
| danger `#dc2626` | `#cdddd4`, `#e5e6dc` | "Block" | 3.42, 3.83 | 4.59 or more |
| danger | `#deefe6`, `#ebebeb`, `#f4f4f4` | Select bar, "Deny", "Leave Group" | 4.04, 4.05, 4.39 | passes |
| warn `#b45309` | `#e6f3ec` | "Approval" in the list | 4.39 | 4.56 |
| muted `#66666e` | `#d6e3dc` | Text in the search pill | 4.30 | 4.57 |
| sender's name `#c04a68` | the bare wallpaper | Name over a sticker | 2.15, 3.67 | passes: the name now has the bubble's background |

## Failing pairs, dark

| Text | On | Where | Now | New |
|---|---|---|---|---|
| accent `#64b5ef` | `#315c84` quote in my bubble | Quoted name | 3.13 | 7.01: use `--bubble-me-ink` |
| danger `#f87171` | `#2e3843` | "Deny" | 4.30 | passes |

## What axe could not judge, computed by hand

| Item | Now | Fix |
|---|---|---|
| Placeholder text (the kit sets no color, so the browser's `#757575` shows) | light 3.48 (search), 3.86 (composer); dark 4.08 | `::placeholder { color: var(--muted); opacity: 1 }` |
| Time in my bubble, dark (`.bub .at`, opacity .62) | 4.24 | opacity .7. The other bubbles pass: 5.19 to 6.47 |
| Checkbox line (`--rule-strong`) | light 1.48, dark 1.90 (needs 3) | `--control`: 3.13, 3.03 |
| Switch that is off | light 1.34, dark 1.75 (needs 3) | `--control` |

## Not solved by a token

- **A photo passing under the glass header.** At worst (black under light glass, white under dark glass) `--muted` falls to 3.19
  and 2.57; `--ink` in dark keeps 6.31. The app already uses 90% glass for photo wallpapers; the header needs that, or
  `--ink-2` for its second line, when media is under it.
- **Senders' names** use a color per person. Only the demo colors were checked, on bubbles.

## Other axe results

| Rule | Where | State |
|---|---|---|
| `label-content-name-mismatch` | Account button: the photo's initials "SN" are not in "My account" | Kit: initials are decoration (`aria-hidden`), or name it "Sami Nasser, my account" |
| `label-content-name-mismatch` | `.fd-stack3`, the story stack in the header | 40-feed.js |
| `nested-interactive` | Select messages | Fixed: what is inside a selectable row is `inert` |
| `label-content-name-mismatch` | Jump to newest: its count was not in its name | Fixed |
| `document-title` | My scan build had no title | Not a design issue |

Not scanned: other areas' screens, Arabic, and `:hover` and `:focus` colors.

// What the code can show: every address, side pane, `openSheet` tag, and every use of an overlay component. Read from
// the source with regular expressions, so an entry is named by its file and the component it stands in, never by a line.
import { Glob } from "bun"
import { CHANNEL_PAGES, GROUP_PAGES, SETTINGS_PAGES } from "../../src/app/route.ts"

export const SRC = new URL("../../src/", import.meta.url).pathname
/** Components of `src/ui` that put something over the page. A tooltip repeats its button's name, so it isn't one. */
const OVERLAY = [
  "Surface",
  "Sheet",
  "Menu",
  "ContextMenu",
  "Confirm",
  "AlertDialog",
  "BottomSheet",
  "Popover",
  "Layer",
  "MenuSurface",
  "Select",
  "Stage",
  "Viewer",
]

const names = (text: string, from: string, re: RegExp) => {
  const start = text.indexOf(from)
  const end = text.indexOf("\nexport ", start + from.length)
  return [...text.slice(start, end < 0 ? undefined : end).matchAll(re)].map((m) => m[1]!)
}

/** `Ui` fields that only keep a value. Any other one is a pane or mode of the app, and needs a line. */
const VALUES =
  /^(sheet|newRules|missing|groupFailed|groupTries|drafts|stickerPicks|recent\w+|suggestStickers|panelTab|threadRootId|\w+Width|theme|chatTheme|wallpaperImage|lastSearches|listKind|botThreadsQuery|replyingTo|linkDismissed|pending|alsoSendToRoom|internalNote|composerFocus|shownBlocked|filesBack|lastRoomId|\w*[fF]olderId|feedTap|channelTopic|joined|goneIds|goneItems|sentCounts|firstRun|notifyAsked|policyNoticeClosed|pushFor|threadsPanel|pinsPanel)$/

/** `route:Home`, `settings:theme`, `side:pins`, `sheet:Profile`, `ui:find`, and `features/new/NewDialog.tsx#NewDialog:Sheet`
 *  (`…:Sheet-2` for the second one in the same component). */
export const inCode = async (): Promise<ReadonlyArray<string>> => {
  const out = new Set<string>()
  const read = (f: string) => Bun.file(SRC + f).text()
  const route = await read("app/route.ts")
  for (const x of names(route, "export type AppRoute", /_tag: "(\w+)"/g)) out.add(`route:${x}`)
  for (const x of names(route, "export type Side", /_tag: "(\w+)"/g)) out.add(`side:${x}`)
  for (const x of SETTINGS_PAGES) out.add(`settings:${x}`)
  for (const x of GROUP_PAGES) out.add(`group:${x}`)
  for (const x of CHANNEL_PAGES) out.add(`channel:${x}`)
  for (const x of names(await read("app/ui.ts"), "export type Sheet", /readonly _tag: "(\w+)"/g)) out.add(`sheet:${x}`)
  for (const x of names(await read("app/ui.ts"), "export interface Ui ", /\n  readonly (\w+):/g))
    if (!VALUES.test(x)) out.add(`ui:${x}`)

  for (const file of [...new Glob("**/*.tsx").scanSync(SRC)].sort()) {
    if (file.startsWith("ui/")) continue
    let within = ""
    for (const line of (await read(file)).split("\n")) {
      within = /^(?:export )?(?:default )?(?:const|function) (\w+)/.exec(line)?.[1] ?? within
      const tag = /<(\w+)(?=[\s>/]|$)/g
      const add = (what: string) => {
        const name = `${file}#${within}:${what}`
        let n = 1
        while (out.has(n === 1 ? name : `${name}-${n}`)) n++
        out.add(n === 1 ? name : `${name}-${n}`)
      }
      for (const [, name] of line.matchAll(tag)) if (OVERLAY.includes(name!)) add(name!)
      if (/role="(dialog|menu)"/.test(line)) add("own")
    }
  }
  return [...out]
}

if (import.meta.main) console.log((await inCode()).join("\n"))

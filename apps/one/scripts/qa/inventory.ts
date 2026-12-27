// The list of everything the app can show, and its check against the code: `bun inventory.ts` fails when the code has a
// route, sheet, menu, dialog or pane that no line has, or a line has one that is gone.
import { inCode, SRC } from "./code.ts"

export interface Line {
  readonly id: string
  readonly kind: "route" | "pane" | "sheet" | "dialog" | "menu" | "popover" | "viewer"
  readonly area: string
  readonly file: string
  /** The address and what to press (steps.ts). Empty: not written yet. */
  readonly how: string
  /** The first is `how` itself. */
  readonly states: ReadonlyArray<string>
  /** The other states: "?query" is added to the address of `how`; anything else is a `how` of its own. */
  readonly with?: Readonly<Record<string, string>>
  /** What it shows in the code, by the names of code.ts. */
  readonly code: ReadonlyArray<string>
  /** The only widths that have it, and why. */
  readonly only?: ReadonlyArray<number>
  readonly why?: string
}

export const lines = async (): Promise<ReadonlyArray<Line>> =>
  (await Bun.file(new URL("inventory.jsonl", import.meta.url)).text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Line)

export const howOf = (line: Line, state: string): string => {
  const own = line.with?.[state]
  if (own === undefined) return line.how
  if (!own.startsWith("?")) return own
  const [address, ...steps] = line.how.split(" > ")
  // `?offline` takes a second to come.
  const wait = own.includes("offline") ? ["wait 1300"] : []
  return [`${address}${address!.includes("?") ? "&" : "?"}${own.slice(1)}`, ...wait, ...steps].join(" > ")
}

/** What is wrong with the list; empty when it matches the code. */
export const check = async (): Promise<ReadonlyArray<string>> => {
  const list = await lines()
  const code = new Set(await inCode())
  const listed = new Set(list.flatMap((l) => l.code))
  const ids = list.map((l) => l.id)
  const files = await Promise.all(list.map(async (l) => [l, await Bun.file(SRC + l.file).exists()] as const))
  return [
    ...[...code].filter((x) => !listed.has(x)).map((x) => `no line has ${x}`),
    ...[...listed].filter((x) => !code.has(x)).map((x) => `the code no longer has ${x}`),
    ...ids.filter((x, i) => ids.indexOf(x) !== i).map((x) => `two lines are called ${x}`),
    ...files.filter(([, there]) => !there).map(([l]) => `${l.id}: no file ${l.file}`),
  ]
}

if (import.meta.main) {
  const wrong = await check()
  console.log(wrong.join("\n") || "The inventory has everything the code has.")
  process.exit(wrong.length > 0 ? 1 : 0)
}

// What was picked, dropped or pasted, sorted for sending: what this server takes, a message's worth now, the rest after.
import { fileTooBig } from "@nawah/client"
import { MAX_ALBUM, type ServerRules } from "@nawah/contracts"
import type { Picked } from "./picked.ts"

export interface Batch {
  readonly files: ReadonlyArray<Picked>
  /** More than one message holds: these are next. */
  readonly rest: ReadonlyArray<Picked>
  /** Bigger than this server takes. */
  readonly tooBig: ReadonlyArray<Picked>
}
export const NO_BATCH: Batch = { files: [], rest: [], tooBig: [] }

export const addTo = (b: Batch, picked: ReadonlyArray<Picked>, rules: ServerRules, max: number = MAX_ALBUM): Batch => {
  const big = (f: Picked) => fileTooBig(rules, f.size) !== null
  const all = [...b.files, ...b.rest, ...picked.filter((f) => !big(f))]
  return { files: all.slice(0, max), rest: all.slice(max), tooBig: [...b.tooBig, ...picked.filter(big)] }
}
/** Takes one away; the next in line takes its place. */
export const without = (b: Batch, key: string, max: number = MAX_ALBUM): Batch => {
  const all = [...b.files, ...b.rest].filter((f) => f.key !== key)
  return { ...b, files: all.slice(0, max), rest: all.slice(max) }
}
/** What is left once this message is sent. */
export const afterSend = (b: Batch, max: number = MAX_ALBUM): Batch => ({
  files: b.rest.slice(0, max),
  rest: b.rest.slice(max),
  tooBig: [],
})

import { describe, expect, it } from "vitest"
import {
  DEFAULT_LEVEL_CAPS,
  RUNTIME_MODES,
  standInLimit,
  supportedMode,
  turnMode,
  type RuntimeMode,
} from "../src/index.ts"

// Every combination of what decides a turn's mode, against the rules of specs/bot-model/SPEC.md §1 "The mode of a turn"
// written out again here, as numbers: 0 Ask, 1 Accept edits, 2 Auto, 3 Full access.

type Asker = "owner" | "trusted" | "user" | "visitor" | "stranger's words"
type Rank = 0 | 1 | 2 | 3
const RANKS: ReadonlyArray<Rank> = [0, 1, 2, 3]
const ORNONE: ReadonlyArray<Rank | null> = [null, ...RANKS]
const ASKERS: ReadonlyArray<Asker> = ["owner", "trusted", "user", "visitor", "stranger's words"]
/** What a provider can list; null: no list, which means every mode. */
const PROVIDERS: ReadonlyArray<ReadonlyArray<Rank> | null> = [
  null,
  [],
  [0, 1, 2, 3],
  [0],
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 1, 2],
  [0, 1, 3],
  [0, 2, 3],
]

interface Row {
  readonly asker: Asker
  readonly bot: Rank
  /** The Group's "when the owner asks", "when others ask" and its admins' limit. */
  readonly place: Rank | null
  readonly member: Rank | null
  readonly limit: Rank | null
  readonly server: Rank
  /** The Bot's cap for the asker's level (an outside person's is the `user` one). */
  readonly cap: Rank | null
}

/** Rules 1 to 5 and 7. */
const allowed = (r: Row): number => {
  // 4. Someone else's payload always asks.
  if (r.asker === "stranger's words") return 0
  // 1. The owner.
  const owner = r.place ?? r.bot
  const cap = r.cap ?? r.bot
  const others = {
    owner,
    // 2. Others: the members' mode replaces the `user` cap; `trusted` keeps its own when that allows more.
    user: r.member ?? cap,
    trusted: r.member === null ? cap : Math.max(r.member, cap),
    // 5. The members' mode never applies to an outside person.
    visitor: cap,
  }[r.asker]
  // 3 and 7. Never above the Group's limit, nor the server's.
  return Math.min(owner, others, r.limit ?? 3, r.server)
}

/** Rule 6 and "Unsupported modes". */
const runs = (r: Row, provider: ReadonlyArray<Rank> | null): number => {
  const mode = allowed(r)
  if (provider === null || provider.length === 0 || (provider as ReadonlyArray<number>).includes(mode)) return mode
  const limited = (r.limit ?? 3) < 3 || r.server < 3
  if (mode === 2 && provider.includes(3) && r.asker === "owner" && !limited) return 3
  if (mode === 3 && provider.includes(2)) return 2
  return 0
}

const name = (r: Rank | null) => (r === null ? null : RUNTIME_MODES[r]!)

/** What the code answers. */
const actual = (r: Row, provider: ReadonlyArray<Rank> | null): RuntimeMode => {
  const level = r.asker === "owner" || r.asker === "trusted" ? r.asker : "user"
  const cap = { ...DEFAULT_LEVEL_CAPS.user, runtimeMode: name(r.cap) }
  // The cap of the level that isn't asking must not matter.
  const other = { ...DEFAULT_LEVEL_CAPS.user, runtimeMode: name(((r.cap ?? 0) === 0 ? 3 : 0) as Rank) }
  const { mode } = turnMode({
    bot: {
      runtimeMode: name(r.bot)!,
      levelCaps: level === "trusted" ? { trusted: cap, user: other } : { trusted: other, user: cap },
    },
    level,
    place:
      r.place === null && r.member === null && r.limit === null
        ? null
        : { mode: name(r.place), memberMode: name(r.member), limitMode: name(r.limit) },
    outside: r.asker === "stranger's words",
    outsidePerson: r.asker === "visitor",
    serverMax: name(r.server)!,
  })
  return supportedMode(
    mode,
    provider?.map((p) => name(p)!),
    standInLimit(level, name(r.limit), name(r.server)),
  )
}

describe("the mode of a turn", () => {
  it("the order of the modes is the one the table counts in", () => {
    expect(RUNTIME_MODES).toEqual(["approval-required", "auto-accept-edits", "auto", "full-access"])
  })
  it("every combination follows the spec", () => {
    const wrong: Array<unknown> = []
    let rows = 0
    for (const asker of ASKERS)
      for (const bot of RANKS)
        for (const place of ORNONE)
          for (const member of ORNONE)
            for (const limit of ORNONE)
              for (const server of RANKS)
                for (const cap of ORNONE)
                  for (const provider of PROVIDERS) {
                    rows++
                    const row = { asker, bot, place, member, limit, server, cap }
                    const [want, got] = [name(runs(row, provider) as Rank), actual(row, provider)]
                    if (want !== got && wrong.length < 5) wrong.push({ ...row, provider, want, got })
                  }
    expect(wrong).toEqual([])
    expect(rows).toBe(5 * 4 * 5 * 5 * 5 * 4 * 5 * 10)
  })
})

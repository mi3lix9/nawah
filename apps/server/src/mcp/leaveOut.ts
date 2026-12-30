import { GROUP_EVENT_REF, type BotId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { mayReadMessage } from "../consent/mayRead.ts"

type Fields = Record<string, unknown>
const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v)

/** The message a pin notice repeats an excerpt of. */
const pinnedIn = (o: Fields): string | null => {
  if (o["kind"] !== "system" || o["ref"] !== GROUP_EVENT_REF || typeof o["body"] !== "string") return null
  try {
    const event = JSON.parse(o["body"]) as { readonly message?: unknown }
    return typeof event.message === "string" ? event.message : null
  } catch {
    return null
  }
}

/** The messages an object shows text of: itself (whole, quoted or previewed), and the one a pin notice repeats. */
const shows = (o: Fields): ReadonlyArray<string> => {
  const id = o["id"]
  const pinned = pinnedIn(o)
  return [...(typeof id === "string" && id.startsWith("m_") ? [id] : []), ...(pinned === null ? [] : [pinned])]
}

const collect = (value: unknown, ids: Set<string>): void => {
  if (Array.isArray(value)) for (const v of value) collect(v, ids)
  else if (isObject(value)) {
    for (const id of shows(value)) ids.add(id)
    for (const v of Object.values(value)) collect(v, ids)
  }
}

/**
 * What a tool answers, without the messages whose authors haven't allowed this Bot to read them, at any depth and under
 * any key (specs/bot-consent/SPEC.md §1). A list says how many it left out, and where to go on.
 */
export const leaveOut = Effect.fn("BotMcp.leaveOut")(function* (botId: BotId, value: unknown) {
  const ids = new Set<string>()
  collect(value, ids)
  if (ids.size === 0) return value
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ id: string }>`
    SELECT m.id FROM messages m WHERE ${sql.in("m.id", [...ids])} AND ${mayReadMessage(sql, botId)}`.pipe(Effect.orDie)
  const readable = new Set(rows.map((r) => r.id))
  if (readable.size === ids.size) return value
  const kept = (v: unknown) => !isObject(v) || shows(v).every((id) => readable.has(id))
  const walk = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.filter(kept).map(walk)
      : isObject(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, kept(x) ? walk(x) : null]))
        : v
  if (!kept(value)) return "Done. The message is left out: whoever wrote it hasn't allowed you to read it."
  if (!Array.isArray(value)) return walk(value)
  const list = walk(value) as ReadonlyArray<unknown>
  if (list.length === value.length) return list
  const seqs = value.flatMap((v) => (isObject(v) && typeof v["seq"] === "number" ? [v["seq"]] : []))
  return {
    items: list,
    leftOut: value.length - list.length,
    why: "The people who wrote these haven't allowed you to read them.",
    ...(seqs.length > 0 ? { olderBeforeSeq: Math.min(...seqs) } : {}),
  }
})

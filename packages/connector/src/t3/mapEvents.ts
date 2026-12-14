import { Option, Schema } from "effect"
import type { TurnEvent } from "@nawah/contracts"
import { TurnId, T3RequestId } from "@nawah/contracts"
import { T3Message, T3Run, T3TurnItem, type T3ThreadItem } from "./schema.ts"

/**
 * Maps T3 thread stream items to Nawah `TurnEvent`s for one turn: the run that answers one
 * dispatched message. State lives in the closure so a follower can feed it again after a reconnect
 * (a fresh snapshot replays the same items; steps and approvals are sent once, text only on change).
 */
export interface TurnMapper {
  readonly push: (item: T3ThreadItem) => ReadonlyArray<TurnEvent>
  readonly done: () => boolean
  /** True once the agent asked a question T3 now waits on: the follower must stop the thread. */
  readonly asked: () => boolean
}

const decodeMessage = Schema.decodeUnknownOption(T3Message)
const decodeRun = Schema.decodeUnknownOption(T3Run)
const decodeItem = Schema.decodeUnknownOption(T3TurnItem)

/** Shown to the user when T3's agent asks a question. */
const QUESTION_REASON =
  "The agent asked a question. Answering questions from Nawah isn't supported yet; answer it in T3 or stop the turn."

const OPEN = new Set(["idle", "pending", "running", "waiting"])

const oneLine = (text: string, max = 120) => {
  const line = text.trim().split("\n")[0] ?? ""
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null)

export const makeTurnMapper = (turnId: string, messageId: string): TurnMapper => {
  const id = Schema.decodeSync(TurnId)(turnId)
  let runId: string | null = null
  let finished = false
  let asked = false
  let lastText = ""
  let lastError: string | null = null
  const texts = new Map<string, string>()
  const seen = new Set<string>()

  const joined = () => [...texts.values()].filter((t) => t.length > 0).join("\n\n")

  const onRun = (run: T3Run): ReadonlyArray<TurnEvent> => {
    if (run.userMessageId === messageId) runId = run.id
    if (run.id !== runId) return []
    switch (run.status) {
      case "completed":
        finished = true
        return [{ _tag: "Completed", turnId: id, text: joined() }]
      case "failed":
        finished = true
        return [{ _tag: "Failed", turnId: id, reason: lastError ?? "The run failed in T3 Code." }]
      case "cancelled":
      case "interrupted":
      case "rolled_back":
        finished = true
        return [{ _tag: "Stopped", turnId: id }]
      default:
        return []
    }
  }

  const onMessage = (m: T3Message): ReadonlyArray<TurnEvent> => {
    if (m.role !== "assistant" || runId === null || m.runId !== runId) return []
    texts.set(m.id, m.text)
    const text = joined()
    if (text === lastText || text.length === 0) return []
    lastText = text
    return [{ _tag: "Text", turnId: id, text }]
  }

  const step = (
    key: string,
    kind: "tool" | "command" | "file" | "search" | "error",
    title: string,
    detail: string | null,
  ): ReadonlyArray<TurnEvent> => {
    if (seen.has(key)) return []
    seen.add(key)
    return [{ _tag: "Step", turnId: id, step: { kind, title, detail } }]
  }

  const onItem = (item: T3TurnItem): ReadonlyArray<TurnEvent> => {
    if (runId === null || item.runId !== runId) return []
    switch (item.type) {
      case "command_execution":
        return step(item.id, "command", oneLine(str(item.input) ?? item.title ?? "Run a command"), null)
      case "file_change":
        return step(item.id, "file", `Edit ${item.fileName ?? item.title ?? "a file"}`, null)
      case "file_search":
        return step(item.id, "search", `Search ${item.pattern ?? item.title ?? "files"}`, null)
      case "web_search":
        return step(item.id, "search", `Web search ${(item.patterns ?? []).join(", ")}`.trim(), null)
      case "dynamic_tool":
        return step(item.id, "tool", item.toolName ?? item.title ?? "Tool", null)
      case "error":
        lastError = item.failure?.message ?? lastError
        return step(item.id, "error", item.failure?.message ?? item.title ?? "Error", null)
      case "approval_request": {
        const requestId = item.requestId
        if (requestId === undefined || !OPEN.has(item.status) || seen.has(`approval:${requestId}`)) return []
        seen.add(`approval:${requestId}`)
        const summary = oneLine(item.prompt ?? item.title ?? item.reason ?? item.requestKind ?? "Approval needed")
        const detail = item.reason ?? (item.prompt !== undefined && item.prompt !== summary ? item.prompt : null)
        return [
          {
            _tag: "ApprovalRequested",
            turnId: id,
            requestId: Schema.decodeSync(T3RequestId)(requestId),
            tool: item.title ?? item.requestKind ?? "permission",
            summary,
            detail,
          },
        ]
      }
      case "user_input_request":
        if (!OPEN.has(item.status)) return []
        finished = true
        asked = true
        return [{ _tag: "Failed", turnId: id, reason: QUESTION_REASON }]
      default:
        return []
    }
  }

  const record = (type: string, payload: unknown): ReadonlyArray<TurnEvent> => {
    switch (type) {
      case "run.created":
      case "run.updated":
        return Option.match(decodeRun(payload), { onNone: () => [], onSome: onRun })
      case "message.updated":
        return Option.match(decodeMessage(payload), { onNone: () => [], onSome: onMessage })
      case "turn-item.updated":
        return Option.match(decodeItem(payload), { onNone: () => [], onSome: onItem })
      default:
        return []
    }
  }

  return {
    done: () => finished,
    asked: () => asked,
    push: (item) => {
      if (finished) return []
      if (item.kind === "event" && "event" in item) return record(item.event.type, item.event.payload)
      if (item.kind === "snapshot" && "projection" in item) {
        const p = item.projection
        // A snapshot replays history: runs first so the turn's run is known, then text and items.
        // The run's own status goes last so Completed carries the final text.
        const runs = p.runs ?? []
        const mine = runs.find((r) => r.userMessageId === messageId)
        if (mine) runId = mine.id
        const out = [
          ...(p.messages ?? []).flatMap(onMessage),
          ...(p.turnItems ?? []).flatMap(onItem),
          ...(mine ? onRun(mine) : []),
        ]
        return out
      }
      return []
    },
  }
}

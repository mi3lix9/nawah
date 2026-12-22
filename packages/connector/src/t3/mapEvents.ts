import { readFileSync } from "node:fs"
import { join } from "node:path"
import { Option, Schema } from "effect"
import type { TurnEvent } from "@nawah/contracts"
import { MAX_HTML, TurnId, T3RequestId } from "@nawah/contracts"
import { t3AttachmentsDir } from "../discover.ts"
import { T3Message, T3Question, T3Run, T3TodoStep, T3TurnItem, type T3ThreadItem } from "./schema.ts"

/**
 * Maps T3 thread stream items to Nawah `TurnEvent`s for one turn: the run that answers one
 * dispatched message. State lives in the closure so a follower can feed it again after a reconnect
 * (a fresh snapshot replays the same items; steps and approvals are sent once, text only on change).
 * An event counts as sent only once `delivered` says so: `forgetUndelivered` lets a later follow emit
 * again whatever a dropped socket swallowed.
 */
export interface TurnMapper {
  readonly push: (item: T3ThreadItem) => ReadonlyArray<TurnEvent>
  readonly done: () => boolean
  /** True once the agent asked a question Nawah can't read: T3 waits on it, so the follower must stop the thread. */
  readonly stuck: () => boolean
  /** True once a title (not T3's placeholder) was seen: nothing left to wait for. */
  readonly titled: () => boolean
  /** Nawah got this event (one `push` returned). */
  readonly delivered: (event: TurnEvent) => void
  /** Forgets every event `push` returned that Nawah never got, so the next push emits them again. */
  readonly forgetUndelivered: () => void
}

const decodeMessage = Schema.decodeUnknownOption(T3Message)
const decodeRun = Schema.decodeUnknownOption(T3Run)
const decodeItem = Schema.decodeUnknownOption(T3TurnItem)

/** Shown when T3's agent asks a question whose shape Nawah can't read. */
const UNREADABLE_QUESTION =
  "The agent asked a question Nawah can't show. Answer it in T3 Code, or ask again in a new thread."

const decodeQuestions = Schema.decodeUnknownOption(Schema.Array(T3Question))
const decodeSteps = Schema.decodeUnknownOption(Schema.Array(T3TodoStep))

/** Where T3 runs commands in a POSIX shell; anything else counts as unsupported. */
const POSIX = new Set(["linux", "darwin"])

const OPEN = new Set(["idle", "pending", "running", "waiting"])

/** T3's own rule for a title it will replace (placeholderThreadTitle.ts). */
const isPlaceholder = (title: string) => / thread \d+$/u.test(title)
const titleOf = (payload: unknown): string | null =>
  typeof payload === "object" && payload !== null && "title" in payload && typeof payload.title === "string"
    ? payload.title.trim()
    : null

const oneLine = (text: string, max = 120) => {
  const line = text.trim().split("\n")[0] ?? ""
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** The `htmlRender` block of a finished `html_render` call's output (MCP `structuredContent`, or its JSON `content`). */
const htmlRender = (output: unknown): { attachmentId: string; title: unknown } | null => {
  const parse = (v: unknown): Option.Option<unknown> =>
    typeof v === "string" ? Option.liftThrowable((text: string): unknown => JSON.parse(text))(v) : Option.none()
  const block = (v: unknown): unknown =>
    typeof v === "object" && v !== null && "htmlRender" in v ? v.htmlRender : undefined
  const o = typeof output === "string" ? Option.getOrUndefined(parse(output)) : output
  if (typeof o !== "object" || o === null) return null
  const found =
    block(o) ??
    block((o as { structuredContent?: unknown }).structuredContent) ??
    block(Option.getOrUndefined(parse((o as { content?: unknown }).content ?? "")))
  if (typeof found !== "object" || found === null || !("attachmentId" in found)) return null
  const id = found.attachmentId
  return typeof id === "string" && /^[A-Za-z0-9_-]+$/u.test(id)
    ? { attachmentId: id, title: "title" in found ? found.title : undefined }
    : null
}

/** Reads a rendered page's source from T3's attachments dir; null when it is missing. */
const readAttachment = (id: string): string | null => {
  try {
    return readFileSync(join(t3AttachmentsDir(), `${id}.html`), "utf8")
  } catch {
    return null
  }
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null)

export const makeTurnMapper = (
  turnId: string,
  messageId: string,
  /** Source of a rendered page by T3 attachment id; tests pass their own. */
  readPage: (attachmentId: string) => string | null = readAttachment,
  platform: string = process.platform,
): TurnMapper => {
  const id = Schema.decodeSync(TurnId)(turnId)
  let runId: string | null = null
  let finished = false
  let stuck = false
  let lastTodos = ""
  let lastText = ""
  let lastError: string | null = null
  let lastTitle: string | null = null
  const texts = new Map<string, string>()
  const seen = new Set<string>()
  /** How to take back each event Nawah hasn't confirmed. */
  const undo = new Map<TurnEvent, () => void>()
  const out = (event: TurnEvent, takeBack: () => void): ReadonlyArray<TurnEvent> => {
    undo.set(event, takeBack)
    return [event]
  }
  const finish = (event: TurnEvent) =>
    out(event, () => {
      finished = false
      stuck = false
    })

  const joined = () => [...texts.values()].filter((t) => t.length > 0).join("\n\n")

  /** One ThreadTitled per change of the T3 thread's title; T3's placeholder is not a title. */
  const onTitle = (title: string | null): ReadonlyArray<TurnEvent> => {
    if (!title || isPlaceholder(title) || title === lastTitle) return []
    const before = lastTitle
    lastTitle = title
    return out({ _tag: "ThreadTitled", turnId: id, title }, () => void (lastTitle = before))
  }

  const onRun = (run: T3Run): ReadonlyArray<TurnEvent> => {
    if (run.userMessageId === messageId) runId = run.id
    if (run.id !== runId) return []
    switch (run.status) {
      case "completed":
        finished = true
        return finish({ _tag: "Completed", turnId: id, text: joined() })
      case "failed":
        finished = true
        return finish({ _tag: "Failed", turnId: id, reason: lastError ?? "The run failed in T3 Code." })
      case "cancelled":
      case "interrupted":
      case "rolled_back":
        finished = true
        return finish({ _tag: "Stopped", turnId: id })
      default:
        return []
    }
  }

  const onMessage = (m: T3Message): ReadonlyArray<TurnEvent> => {
    if (m.role !== "assistant" || runId === null || m.runId !== runId) return []
    texts.set(m.id, m.text)
    const text = joined()
    if (text === lastText || text.length === 0) return []
    const before = lastText
    lastText = text
    return out({ _tag: "Text", turnId: id, text }, () => void (lastText = before))
  }

  const step = (
    key: string,
    kind: "tool" | "command" | "file" | "search" | "error",
    title: string,
    detail: string | null,
  ): ReadonlyArray<TurnEvent> => {
    if (seen.has(key)) return []
    seen.add(key)
    return out({ _tag: "Step", turnId: id, step: { kind, title, detail } }, () => void seen.delete(key))
  }

  /** One Html event per finished `html_render` call; a missing or oversize page is skipped. */
  const html = (item: T3TurnItem): ReadonlyArray<TurnEvent> => {
    const key = `html:${item.id}`
    if (item.status !== "completed" || !item.toolName?.endsWith("html_render") || seen.has(key)) return []
    const render = htmlRender(item.output)
    const source = render === null ? null : readPage(render.attachmentId)
    if (source === null || source.length === 0 || source.length > MAX_HTML) return []
    seen.add(key)
    const title = typeof render?.title === "string" ? render.title.trim().slice(0, 200) : ""
    const page = { title: title || "Page", html: source }
    return out({ _tag: "Html", turnId: id, page }, () => void seen.delete(key))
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
        return [...step(item.id, "tool", item.toolName ?? item.title ?? "Tool", null), ...html(item)]
      case "error":
        lastError = item.failure?.message ?? lastError
        return step(item.id, "error", item.failure?.message ?? item.title ?? "Error", null)
      case "approval_request": {
        const requestId = item.requestId
        if (requestId === undefined || !OPEN.has(item.status) || seen.has(`approval:${requestId}`)) return []
        const key = `approval:${requestId}`
        seen.add(key)
        const summary = oneLine(item.prompt ?? item.title ?? item.reason ?? item.requestKind ?? "Approval needed")
        const detail = item.reason ?? (item.prompt !== undefined && item.prompt !== summary ? item.prompt : null)
        return out(
          {
            _tag: "ApprovalRequested",
            turnId: id,
            requestId: Schema.decodeSync(T3RequestId)(requestId),
            tool: item.title ?? item.requestKind ?? "permission",
            summary,
            detail,
            ...(item.prompt === undefined ? {} : { text: item.prompt }),
            ...(item.requestKind === "command" && item.prompt !== undefined && POSIX.has(platform)
              ? { shell: "posix" as const }
              : {}),
          },
          () => void seen.delete(key),
        )
      }
      case "user_input_request": {
        const requestId = item.requestId
        const key = `question:${requestId}`
        if (requestId === undefined || !OPEN.has(item.status) || seen.has(key)) return []
        const questions = decodeQuestions(item.questions)
        if (Option.isNone(questions)) {
          finished = true
          stuck = true
          return finish({ _tag: "Failed", turnId: id, reason: UNREADABLE_QUESTION })
        }
        seen.add(key)
        return out(
          {
            _tag: "QuestionAsked",
            turnId: id,
            requestId: Schema.decodeSync(T3RequestId)(requestId),
            questions: questions.value.map((q) => ({
              id: q.id,
              header: q.header ?? "",
              question: q.question,
              options: q.options.map((o) => ({
                label: o.label,
                description: o.description ?? "",
                value: o.value ?? null,
              })),
              multiSelect: q.multiSelect ?? false,
              // T3 treats a missing flag as "free text allowed".
              allowCustomAnswer: q.allowCustomAnswer ?? true,
            })),
          },
          () => void seen.delete(key),
        )
      }
      case "todo_list": {
        const steps = decodeSteps(item.steps)
        if (Option.isNone(steps)) return []
        const items = steps.value.map((s) => ({ text: s.text, status: s.status }))
        const json = JSON.stringify(items)
        if (json === lastTodos) return []
        const before = lastTodos
        lastTodos = json
        return out({ _tag: "Todos", turnId: id, items }, () => void (lastTodos = before))
      }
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
        // Any thread event carries the whole thread, title included (T3 names it with `thread.metadata-updated`).
        return type.startsWith("thread.") ? onTitle(titleOf(payload)) : []
    }
  }

  return {
    done: () => finished,
    stuck: () => stuck,
    titled: () => lastTitle !== null,
    delivered: (event) => void undo.delete(event),
    forgetUndelivered: () => {
      for (const takeBack of [...undo.values()].reverse()) takeBack()
      undo.clear()
    },
    push: (item) => {
      // After the turn ended only the title still matters: T3 may name the thread up to ~45 s late.
      if (finished) {
        if (item.kind === "event" && "event" in item && item.event.type.startsWith("thread."))
          return onTitle(titleOf(item.event.payload))
        return item.kind === "snapshot" && "projection" in item ? onTitle(item.projection.thread?.title ?? null) : []
      }
      if (item.kind === "event" && "event" in item) return record(item.event.type, item.event.payload)
      if (item.kind === "snapshot" && "projection" in item) {
        const p = item.projection
        // A snapshot replays history: runs first so the turn's run is known, then text and items.
        // The run's own status goes last so Completed carries the final text.
        const runs = p.runs ?? []
        const mine = runs.find((r) => r.userMessageId === messageId)
        if (mine) runId = mine.id
        const out = [
          ...onTitle(p.thread?.title ?? null),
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

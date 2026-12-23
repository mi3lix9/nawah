import { readFileSync } from "node:fs"
import { join } from "node:path"
import { Option, Schema } from "effect"
import type { TurnEvent } from "@nawah/contracts"
import { MAX_HTML, NAWAH_STEP, TurnId, T3RequestId } from "@nawah/contracts"
import { t3AttachmentsDir } from "../discover.ts"
import {
  T3AnyItem,
  T3Message,
  T3Question,
  T3Run,
  T3TodoStep,
  T3TurnItem,
  type T3Projection,
  type T3ThreadItem,
} from "./schema.ts"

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
  /**
   * The turn is followed again after a reconnect: what still waits for an answer is asked again. `fresh`: this mapper
   * never saw the turn, so the steps and pages the next snapshot has are taken as shown.
   */
  readonly resume: (fresh: boolean) => void
}

const decodeMessage = Schema.decodeUnknownOption(T3Message)
const decodeRun = Schema.decodeUnknownOption(T3Run)
const decodeItem = Schema.decodeUnknownOption(T3TurnItem)
const decodeAnyItem = Schema.decodeUnknownOption(T3AnyItem)

/**
 * The item types that aren't an agent doing something (T3 `OrchestrationV2TurnItem`, 0.1.17): what was said and thought,
 * plans, and T3's own bookkeeping. Every other type, also one T3 adds later, is a step: the server relies on hearing of
 * everything an agent does (`CAPABILITY_ALL_STEPS`).
 */
const NOT_A_STEP: ReadonlySet<string> = new Set([
  "user_message",
  "assistant_message",
  "reasoning",
  "proposed_plan",
  "todo_list",
  "notification",
  "system_notice",
  "checkpoint",
  "compaction",
  "handoff",
  "fork",
  "run_interrupt_request",
  "run_interrupt_result",
])

/** Titles of the steps T3 has no better words for. */
const STEP_TITLES: Readonly<Record<string, string>> = {
  thread_created: "Start a T3 Code thread",
  secret_request: "Ask for a secret in T3 Code",
  link_request: "Ask to link a computer in T3 Code",
  handoff_request: "Ask to move the thread to another computer",
  feedback_request: "Ask to send feedback on T3 Code",
}

/** "some_new_tool" as "Some new tool". */
const typeWords = (type: string) => {
  const words = oneLine(type.replaceAll("_", " "))
  return words === "" ? "Tool" : words[0]!.toUpperCase() + words.slice(1)
}

/** Shown when T3's agent asks a question whose shape Nawah can't read. */
const UNREADABLE_QUESTION =
  "The agent asked a question Nawah can't show. Answer it in T3 Code, or ask again in a new thread."

const decodeQuestions = Schema.decodeUnknownOption(Schema.Array(T3Question))
const decodeSteps = Schema.decodeUnknownOption(Schema.Array(T3TodoStep))

/** Where T3 runs commands in a POSIX shell; anything else counts as unsupported. */
const POSIX = new Set(["linux", "darwin"])

const OPEN = new Set(["idle", "pending", "running", "waiting"])

/** A run in one of these waits for nothing any more. */
const ENDED_RUN = new Set(["completed", "failed", "cancelled", "interrupted", "rolled_back"])

/** The provider's id of an item, when T3 is sure of it. */
const nativeIdOf = (item: T3TurnItem) =>
  item.nativeItemRef?.strength === "strong" ? (item.nativeItemRef.nativeId ?? null) : null

/** The requests of `messageId`'s run that T3 still waits on; null: T3 doesn't have that run. */
export const openRequestsOf = (projection: T3Projection, messageId: string): ReadonlyArray<string> | null => {
  const run = projection.runs?.find((r) => r.userMessageId === messageId)
  if (!run) return null
  if (ENDED_RUN.has(run.status)) return []
  // One that can't be read isn't a request.
  return (projection.turnItems ?? [])
    .flatMap((raw) => Option.toArray(decodeItem(raw)))
    .flatMap((i) =>
      i.runId === run.id &&
      (i.type === "approval_request" || i.type === "user_input_request") &&
      OPEN.has(i.status) &&
      i.requestId !== undefined
        ? [i.requestId]
        : [],
    )
}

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
  /** The name this connector gave Nawah's MCP server in T3; null: it has none there. */
  mcpServer: string | null = null,
): TurnMapper => {
  const id = Schema.decodeSync(TurnId)(turnId)
  let runId: string | null = null
  let finished = false
  let stuck = false
  let lastTodos = ""
  let lastText = ""
  let lastError: string | null = null
  let lastTitle: string | null = null
  let caughtUp = true
  const texts = new Map<string, string>()
  const seen = new Set<string>()
  /** The turn's tool calls by the provider's id, which the approval of one has too. */
  const calls = new Map<string, { readonly toolName: string; readonly input: unknown }>()
  const prefix = mcpServer === null ? null : `mcp__${mcpServer}__`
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

  /**
   * The Nawah tool an approval is for. It goes by the call itself, never by the approval's words, and by a server name
   * only T3's own settings have: a project's `.mcp.json` can name a server "nawah", not this.
   */
  const nawahTool = (item: T3TurnItem) => {
    const nativeId = nativeIdOf(item)
    const call = nativeId === null ? undefined : calls.get(nativeId)
    return prefix !== null && call?.toolName.startsWith(prefix)
      ? { name: call.toolName.slice(prefix.length), input: call.input ?? null }
      : null
  }
  /** Any other item. `title` when T3 gave one. */
  const otherStep = (item: T3AnyItem, title: string | null = null): ReadonlyArray<TurnEvent> =>
    NOT_A_STEP.has(item.type)
      ? []
      : step(item.id, "tool", STEP_TITLES[item.type] ?? (title === null ? typeWords(item.type) : oneLine(title)), null)

  /** An item of this run whose fields can't be read still counts as something the agent did. */
  const onUnreadItem = (payload: unknown): ReadonlyArray<TurnEvent> =>
    Option.match(decodeAnyItem(payload), {
      onNone: () => [],
      onSome: (item) => (runId === null || item.runId !== runId ? [] : otherStep(item)),
    })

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
      case "dynamic_tool": {
        const nativeId = nativeIdOf(item)
        if (nativeId !== null && item.toolName) calls.set(nativeId, { toolName: item.toolName, input: item.input })
        const name = item.toolName ?? item.title ?? "Tool"
        const shown = prefix !== null && name.startsWith(prefix) ? `${NAWAH_STEP}${name.slice(prefix.length)}` : name
        return [...step(item.id, "tool", shown, null), ...html(item)]
      }
      case "subagent":
        return step(item.id, "tool", `Agent: ${oneLine(str(item.title) ?? item.prompt ?? "a task", 110)}`, null)
      case "error":
        lastError = item.failure?.message ?? lastError
        return step(item.id, "error", item.failure?.message ?? item.title ?? "Error", null)
      case "approval_request": {
        const requestId = item.requestId
        if (requestId === undefined || !OPEN.has(item.status) || seen.has(`approval:${requestId}`)) return []
        const key = `approval:${requestId}`
        seen.add(key)
        const ours = nawahTool(item)
        // Our own tool is named without the server's private name, its arguments below; `text` stays as T3 has it.
        const summary = ours
          ? `${NAWAH_STEP}${ours.name}`
          : oneLine(item.prompt ?? item.title ?? item.reason ?? item.requestKind ?? "Approval needed")
        const detail = ours
          ? JSON.stringify(ours.input, null, 2)
          : (item.reason ?? (item.prompt !== undefined && item.prompt !== summary ? item.prompt : null))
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
            ...(ours ? { nawahTool: ours } : {}),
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
        return otherStep(item, str(item.title))
    }
  }

  const readItem = (payload: unknown): ReadonlyArray<TurnEvent> =>
    Option.match(decodeItem(payload), { onNone: () => onUnreadItem(payload), onSome: onItem })

  const record = (type: string, payload: unknown): ReadonlyArray<TurnEvent> => {
    switch (type) {
      case "run.created":
      case "run.updated":
        return Option.match(decodeRun(payload), { onNone: () => [], onSome: onRun })
      case "message.updated":
        return Option.match(decodeMessage(payload), { onNone: () => [], onSome: onMessage })
      case "turn-item.updated":
        return readItem(payload)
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
    resume: (fresh) => {
      caughtUp = !fresh
      for (const key of seen) if (key.startsWith("approval:") || key.startsWith("question:")) seen.delete(key)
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
          ...(p.turnItems ?? []).flatMap(readItem),
          ...(mine ? onRun(mine) : []),
        ]
        if (caughtUp) return out
        caughtUp = true
        return out.filter((e) => {
          const shown = e._tag === "Step" || e._tag === "Html"
          if (shown) undo.delete(e)
          return !shown
        })
      }
      return []
    },
  }
}

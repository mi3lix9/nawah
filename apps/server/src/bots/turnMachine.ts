import type {
  ApprovalAction,
  BotState,
  HtmlPage,
  Question,
  T3RequestId,
  T3ThreadId,
  TurnState,
  TurnStep,
} from "@nawah/contracts"

/**
 * The lifecycle of one Bot turn as a pure function: (machine, event) -> (machine, effects).
 * The Bot entity runs the effects; nothing here touches I/O, so every case is a plain unit test.
 * SPEC §19 records that this replaces the XState machine the stack contract names.
 *
 *   queued -> starting -> running <-> awaiting-approval -> completed | failed | stopped | interrupted
 */
export interface Machine {
  readonly state: TurnState
  /** Approvals asked for and not yet answered. `awaiting-approval` while above zero. */
  readonly pending: number
  /** T3 confirmed a thread for this turn. Only a turn without one is replayed after a reconnect. */
  readonly hasThread: boolean
}

export const initial: Machine = { state: "queued", pending: 0, hasThread: false }

export const isTerminal = (state: TurnState): boolean =>
  state === "completed" || state === "failed" || state === "stopped" || state === "interrupted"

export interface ApprovalAsk {
  readonly requestId: T3RequestId
  readonly tool: string
  readonly summary: string
  readonly detail: string | null
  /** Set when the agent asked questions (tool "question"). */
  readonly questions?: ReadonlyArray<Question>
  /** The prefix rule its approval may offer. */
  readonly similar?: string | null
  /** A call of one of Nawah's own tools: what the card says it will do. */
  readonly action?: ApprovalAction | null
}

export type Event =
  /** The Bot is online and nothing else runs: start this turn. */
  | { readonly _tag: "Begin" }
  | { readonly _tag: "Started"; readonly t3ThreadId: T3ThreadId }
  | { readonly _tag: "StartFailed"; readonly error: string }
  | { readonly _tag: "Text"; readonly text: string }
  | { readonly _tag: "Step"; readonly step: TurnStep }
  | { readonly _tag: "Html"; readonly page: HtmlPage }
  /** An approval no rule covers: the owner has to decide. */
  | ({ readonly _tag: "ApprovalNeeded" } & ApprovalAsk)
  | { readonly _tag: "AutoAllowed"; readonly requestId: T3RequestId; readonly summary: string }
  /** One of Nawah's own tools that needs no approval: nobody is told. */
  | { readonly _tag: "ToolAllowed"; readonly requestId: T3RequestId }
  /** The owner answered one approval (the Respond command already went out). */
  | { readonly _tag: "Decided" }
  | { readonly _tag: "Completed"; readonly text: string }
  | { readonly _tag: "Failed"; readonly reason: string }
  /** T3 reports the run stopped. */
  | { readonly _tag: "Stopped" }
  /** Someone pressed Stop. */
  | { readonly _tag: "StopRequested" }
  /**
   * `resumable`: T3 can be asked about this turn again when the computer is back. `forGood`: end the turn even when T3
   * never confirmed it, instead of sending it again.
   */
  | { readonly _tag: "ConnectorLost"; readonly resumable: boolean; readonly forGood?: boolean }

export type Outcome = "completed" | "failed" | "stopped" | "interrupted"

export type Effect =
  | { readonly _tag: "CreateReply" }
  | { readonly _tag: "SendStart" }
  | { readonly _tag: "SaveThread"; readonly t3ThreadId: T3ThreadId }
  | { readonly _tag: "SetReplyText"; readonly text: string }
  | { readonly _tag: "PostStep"; readonly step: TurnStep }
  | { readonly _tag: "PostHtml"; readonly page: HtmlPage }
  | ({ readonly _tag: "CreateApproval" } & ApprovalAsk)
  | { readonly _tag: "AutoRespond"; readonly requestId: T3RequestId }
  /** T3's run must end: said now, or once the computer is back, and before the next turn starts. */
  | { readonly _tag: "SendStop" }
  /** Closes the reply message. `text` is T3's final text when it sent one; `reason` is a short note for the reader. */
  | {
      readonly _tag: "Finalize"
      readonly outcome: Outcome
      readonly text: string | null
      readonly reason: string | null
    }
  | { readonly _tag: "ExpirePending" }
  /** Back to the front of the queue; the T3 thread was never confirmed, so `StartTurn` is sent again. */
  | { readonly _tag: "Requeue" }
  | { readonly _tag: "EndTurn" }

export interface Step {
  readonly machine: Machine
  readonly effects: ReadonlyArray<Effect>
}

const same = (machine: Machine, effects: ReadonlyArray<Effect> = []): Step => ({ machine, effects })

const end = (
  machine: Machine,
  state: Outcome,
  text: string | null,
  reason: string | null,
  extra: ReadonlyArray<Effect> = [],
): Step => ({
  machine: { ...machine, state, pending: 0 },
  effects: [
    ...extra,
    { _tag: "Finalize", outcome: state, text, reason },
    { _tag: "ExpirePending" },
    { _tag: "EndTurn" },
  ],
})

const inFlight = (state: TurnState): boolean =>
  state === "starting" || state === "running" || state === "awaiting-approval"

export const transition = (m: Machine, e: Event): Step => {
  // A finished turn takes no more events: late ones from T3 or the connector are dropped.
  if (isTerminal(m.state)) return same(m)

  switch (e._tag) {
    case "Begin":
      return m.state === "queued"
        ? { machine: { ...m, state: "starting" }, effects: [{ _tag: "CreateReply" }, { _tag: "SendStart" }] }
        : same(m)

    case "StopRequested":
      if (m.state === "queued") return end(m, "stopped", null, null)
      return end(m, "stopped", null, "Stopped.", m.hasThread ? [{ _tag: "SendStop" }] : [])

    case "ConnectorLost":
      if (m.state === "queued") return same(m)
      if (!m.hasThread && e.forGood !== true)
        return {
          machine: { ...m, state: "queued", pending: 0 },
          effects: [{ _tag: "ExpirePending" }, { _tag: "Requeue" }],
        }
      // T3 keeps an Approval open while Nawah is away, so its answer can wait.
      if (e.resumable && m.state === "awaiting-approval") return same(m)
      return end(
        m,
        "interrupted",
        null,
        "Interrupted: your computer went offline.",
        m.hasThread ? [{ _tag: "SendStop" }] : [],
      )

    default:
      break
  }

  // Everything below describes a turn that was started.
  if (!inFlight(m.state)) return same(m)

  switch (e._tag) {
    case "Started":
      return { machine: { ...m, hasThread: true }, effects: [{ _tag: "SaveThread", t3ThreadId: e.t3ThreadId }] }
    case "StartFailed":
      return m.state === "starting" ? end(m, "failed", null, `Couldn't start this turn: ${e.error}`) : same(m)
    // Events can overtake the start result: they prove the run began.
    case "Text":
      return { machine: running(m), effects: [{ _tag: "SetReplyText", text: e.text }] }
    case "Step":
      return { machine: running(m), effects: [{ _tag: "PostStep", step: e.step }] }
    case "Html":
      return { machine: running(m), effects: [{ _tag: "PostHtml", page: e.page }] }
    case "AutoAllowed":
      return {
        machine: running(m),
        effects: [
          { _tag: "AutoRespond", requestId: e.requestId },
          { _tag: "PostStep", step: { kind: "info", title: "Allowed by your rule", detail: e.summary } },
        ],
      }
    case "ToolAllowed":
      return { machine: running(m), effects: [{ _tag: "AutoRespond", requestId: e.requestId }] }
    case "ApprovalNeeded": {
      return {
        machine: { ...m, state: "awaiting-approval", pending: m.pending + 1 },
        effects: [{ ...e, _tag: "CreateApproval" }],
      }
    }
    case "Decided": {
      const pending = Math.max(0, m.pending - 1)
      return same({ ...m, pending, state: pending > 0 ? "awaiting-approval" : "running" })
    }
    case "Completed":
      return end(m, "completed", e.text, null)
    case "Failed":
      return end(m, "failed", null, `Failed: ${e.reason}`)
    case "Stopped":
      return end(m, "stopped", null, "Stopped.")
    default:
      return same(m)
  }
}

const running = (m: Machine): Machine => (m.state === "starting" ? { ...m, state: "running" } : m)

/** What the header says, from the machine of the running turn (or none), the connector and the queue. */
export const statusOf = (input: {
  readonly online: boolean
  readonly current: TurnState | null
  readonly waiting: number
}): { readonly state: BotState; readonly detail: string | null } => {
  if (!input.online) return { state: "off", detail: "off, messages wait" }
  const waiting = input.waiting > 0 ? `${input.waiting} waiting` : null
  if (input.current === "awaiting-approval") return { state: "needs-you", detail: waiting }
  if (input.current === "starting" || input.current === "running") return { state: "working", detail: waiting }
  return { state: "idle", detail: waiting }
}

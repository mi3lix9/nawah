/**
 * One Bot asking another for something on behalf of an outside person, as a pure function: (state, event) -> what it is
 * now, and whether the Bot that asked is told. `TeamRunService` keeps the rows and reads the facts; nothing here
 * touches I/O (specs/bot-model/SPEC.md §2 "Requests between Bots").
 *
 *   open -> answered | failed    once, with the asked Bot's last word; the asker is always told
 *        -> dropped              a person took over: nobody is told
 */
export type RequestState = "open" | "answered" | "failed" | "dropped"

/** Why a Bot couldn't answer, in words that may stand in a visitor's context: nothing of what really went wrong. */
export const REASONS = {
  failed: "something went wrong on its side",
  interrupted: "it was interrupted",
  stopped: "it was stopped",
  offline: "its computer is offline",
  unavailable: "it isn't available right now",
  busy: "it has too much to do right now",
  limit: "too many steps were already used on this",
} as const
export type Reason = keyof typeof REASONS

/** The last turn that ended for a request. */
export interface LastTurn {
  readonly state: "completed" | "failed" | "stopped" | "interrupted"
  /** What it said; null: nothing. */
  readonly messageId: string | null
  /** It handed on part of the work, or waited for its owner: what it said was "I asked", not the answer. */
  readonly asked: boolean
}

export type Event =
  /** Something about the asked Bot's work on it changed. */
  | {
      readonly _tag: "Worked"
      /** A turn of it waits or runs; a Bot it asked itself hasn't come back; its owner has an Approval to decide. */
      readonly going: boolean
      readonly last: LastTurn | null
      /** Why its last turn ended, where the turn's state doesn't say. */
      readonly reason?: Reason | undefined
    }
  /** The asked Bot can't, whatever it was doing. */
  | { readonly _tag: "Refused"; readonly reason: Reason }
  /** A person wrote to the outside person, or stopped the Bots. */
  | { readonly _tag: "TakenOver" }

export interface Step {
  readonly state: RequestState
  readonly answer: string | null
  readonly reason: Reason | null
  readonly tell: boolean
}

const failed = (reason: Reason): Step => ({ state: "failed", answer: null, reason, tell: true })

/** null: nothing changes. */
export const transition = (state: RequestState, e: Event): Step | null => {
  if (state !== "open") return null
  switch (e._tag) {
    case "TakenOver":
      return { state: "dropped", answer: null, reason: null, tell: false }
    case "Refused":
      return failed(e.reason)
    case "Worked": {
      if (e.going) return null
      if (e.last === null) return failed(e.reason ?? "unavailable")
      if (e.last.state !== "completed") return failed(e.reason ?? e.last.state)
      // It asked and nothing came of it: there is no last word.
      if (e.last.asked || e.last.messageId === null) return failed("failed")
      return { state: "answered", answer: e.last.messageId, reason: null, tell: true }
    }
  }
}

import type { TeamLimits } from "@nawah/contracts"

/** A turn's level: what the asker is to the Bot. Every step of a team run runs at most at the starter's. */
export type TurnLevel = "owner" | "trusted" | "user"

const RANK: Record<TurnLevel, number> = { user: 0, trusted: 1, owner: 2 }

/** The lower of two levels. */
export const minLevel = (a: TurnLevel, b: TurnLevel): TurnLevel => (RANK[a] <= RANK[b] ? a : b)

export interface StepRow {
  readonly position: number
  readonly botId: string
  readonly askedBy: string | null
}

export type LimitHit = "steps" | "ping-pong"

/**
 * Which of `targets` (Bots `author` mentioned, in order) a run may wake now, and the limit that held the rest back.
 * - `botsPerMessage`: only the first N mentioned are woken; the rest are dropped, not held.
 * - `maxSteps`: the run's steps (reserved ones too) never pass it.
 * - `pingPong`: handoffs between the same two Bots (either way) since `pairFloor`; the first one is a handoff, each
 *   one after it a back-and-forth, and at most `pingPong` of those.
 */
export const admit = (input: {
  readonly author: string
  readonly targets: ReadonlyArray<string>
  readonly steps: ReadonlyArray<StepRow>
  readonly limits: TeamLimits
  readonly maxSteps: number
  readonly pairFloor: number
}): {
  readonly admitted: ReadonlyArray<string>
  readonly held: ReadonlyArray<string>
  readonly hit: LimitHit | null
} => {
  const steps = [...input.steps]
  const admitted: Array<string> = []
  const wanted = input.targets.slice(0, input.limits.botsPerMessage)
  for (let i = 0; i < wanted.length; i++) {
    const target = wanted[i]!
    const held = wanted.slice(i)
    if (steps.length + 1 > input.maxSteps) return { admitted, held, hit: "steps" }
    const pair = steps.filter(
      (s) =>
        s.position >= input.pairFloor &&
        s.askedBy !== null &&
        ((s.askedBy === input.author && s.botId === target) || (s.askedBy === target && s.botId === input.author)),
    ).length
    if (pair > input.limits.pingPong) return { admitted, held, hit: "ping-pong" }
    steps.push({ position: steps.length, botId: target, askedBy: input.author })
    admitted.push(target)
  }
  return { admitted, held: [], hit: null }
}

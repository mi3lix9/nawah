import type { Forbidden } from "@nawah/contracts"
import { READING } from "@nawah/contracts/suspendedCalls"
import { Effect, Stream } from "effect"

/** The handlers of a socket, each refused to a suspended person unless it is in `READING`. */
export const guarded = <H extends object>(handlers: H, acts: Effect.Effect<void, Forbidden>): H =>
  Object.fromEntries(
    Object.entries(handlers).map(([tag, handler]) => {
      if (READING.has(tag)) return [tag, handler]
      const run = handler as (...args: ReadonlyArray<unknown>) => unknown
      return [
        tag,
        (...args: ReadonlyArray<unknown>) => {
          const answer = run(...args)
          return Stream.isStream(answer)
            ? Stream.unwrap(Effect.as(acts, answer))
            : Effect.andThen(acts, answer as Effect.Effect<unknown, unknown, unknown>)
        },
      ]
    }),
  ) as H

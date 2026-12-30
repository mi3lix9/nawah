import type { PersonId } from "@nawah/contracts"
import { Context, Effect, Layer, PubSub, Stream } from "effect"

/** `reports.changes`: apart from `LiveEvents`, so an older app never gets an event it can't decode. */
export class ReportSignals extends Context.Service<
  ReportSignals,
  {
    tell(people: Iterable<PersonId>): Effect.Effect<void>
    changes(me: PersonId): Stream.Stream<"changed">
  }
>()("@nawah/server/reports/ReportSignals") {
  static readonly layer = Layer.effect(
    ReportSignals,
    Effect.gen(function* () {
      const signals = yield* PubSub.sliding<ReadonlySet<PersonId>>(1024)
      return ReportSignals.of({
        tell: (people) => Effect.asVoid(PubSub.publish(signals, new Set(people))),
        changes: (me) =>
          Stream.fromPubSub(signals).pipe(
            Stream.filter((people) => people.has(me)),
            Stream.map(() => "changed" as const),
            // A session that reads slowly needs only the last one.
            Stream.buffer({ capacity: 1, strategy: "sliding" }),
          ),
      })
    }),
  )
}

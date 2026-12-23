import type { PersonId, SummaryEvent } from "@nawah/contracts"
import { Context, Effect, Layer, PubSub, Stream } from "effect"

/**
 * The live stream of `summaries.subscribe`. Apart from `LiveEvents` on purpose: an app that doesn't know summaries never
 * gets an event it can't decode. An event has one person, never an audience, so a private one can't reach a second.
 */
export class SummaryEvents extends Context.Service<
  SummaryEvents,
  {
    publish(personId: PersonId, event: SummaryEvent): Effect.Effect<void>
    subscribe(personId: PersonId): Stream.Stream<SummaryEvent>
  }
>()("@nawah/server/summaries/SummaryEvents") {
  static readonly layer = Layer.effect(
    SummaryEvents,
    Effect.gen(function* () {
      const pubsub = yield* PubSub.sliding<{ readonly personId: PersonId; readonly event: SummaryEvent }>(4096)
      return SummaryEvents.of({
        publish: (personId, event) => PubSub.publish(pubsub, { personId, event }).pipe(Effect.asVoid),
        subscribe: (personId) =>
          Stream.fromPubSub(pubsub).pipe(
            Stream.filter((e) => e.personId === personId),
            Stream.map((e) => e.event),
          ),
      })
    }),
  )
}

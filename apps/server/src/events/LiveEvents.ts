import type { LiveEvent, PersonId } from "@nawah/contracts"
import { Context, Effect, Layer, PubSub, Stream } from "effect"

interface Envelope {
  readonly audience: ReadonlySet<PersonId>
  readonly event: LiveEvent
}

/** Fan-out of LiveEvents. An event reaches only the people in its audience. No replay (SPEC §7.3). */
export class LiveEvents extends Context.Service<
  LiveEvents,
  {
    publish(audience: Iterable<PersonId>, event: LiveEvent): Effect.Effect<void>
    subscribe(personId: PersonId): Stream.Stream<LiveEvent>
  }
>()("@nawah/server/events/LiveEvents") {
  static readonly layer = Layer.effect(
    LiveEvents,
    Effect.gen(function* () {
      const pubsub = yield* PubSub.sliding<Envelope>(4096)
      return LiveEvents.of({
        publish: Effect.fn("LiveEvents.publish")(function* (audience, event) {
          const set = new Set(audience)
          if (set.size > 0) yield* PubSub.publish(pubsub, { audience: set, event })
        }),
        subscribe: (personId) =>
          Stream.fromPubSub(pubsub).pipe(
            Stream.filter((e) => e.audience.has(personId)),
            Stream.map((e) => e.event),
          ),
      })
    }),
  )
}

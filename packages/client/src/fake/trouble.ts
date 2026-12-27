// What goes wrong on demand in the fake server, to see every screen's loading, failed and offline state.
import { Effect } from "effect"
import { tClient } from "../messages.ts"
import { type ApiTag, type Call, Offline } from "../NawahClient.ts"

export class FakeTrouble {
  /** Calls that never answer, and calls that always fail: by name. */
  readonly hold = new Set<string>()
  readonly fail = new Set<string>()
  /** Calls that take this many ms. */
  readonly slow = new Map<string, number>()
  /** Every call: no answer yet, or the server broke. */
  all: "slow" | "error" | null = null
  private isOnline = true
  private readonly listeners = new Set<(online: boolean) => void>()

  get online() {
    return this.isOnline
  }
  /** The connection drops or comes back: the app hears it as it does from a real socket. */
  setOnline(online: boolean) {
    if (online === this.isOnline) return
    this.isOnline = online
    for (const l of this.listeners) l(online)
  }
  listen(l: (online: boolean) => void) {
    this.listeners.add(l)
    return () => void this.listeners.delete(l)
  }

  readonly through = (call: Call): Call =>
    ((tag: ApiTag, payload: never) =>
      Effect.suspend(() => {
        if (this.all === "slow" || this.hold.has(tag)) return Effect.never
        // Decided as it leaves, told when it arrives.
        const words =
          !this.isOnline || this.fail.has(tag) ? "fail.offline" : this.all === "error" ? "fail.unexpected" : null
        return Effect.andThen(
          Effect.sleep(this.slow.get(tag) ?? 0),
          words ? Effect.fail(new Offline({ message: tClient(words) })) : call(tag, payload),
        )
      })) as Call
}

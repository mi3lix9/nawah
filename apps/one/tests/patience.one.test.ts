import type { Call } from "@nawah/client"
import { Effect } from "effect"
import { expect, test } from "one/test"
import { patient } from "../src/session/patience.ts"

const silent = (() => Effect.never) as unknown as Call
const outcome = (tag: string) =>
  Promise.race([
    Effect.runPromise(patient(silent, 30)(tag as "groups.get", {} as never)).then(
      () => "answered",
      (e: { _tag?: string }) => e._tag ?? "error",
    ),
    new Promise((r) => setTimeout(() => r("waiting"), 200)),
  ])

test("a read that is never answered fails; what changes something is waited for", async () => {
  expect(await outcome("groups.get")).toBe("Offline")
  expect(await outcome("threads.inConversation")).toBe("Offline")
  expect(await outcome("messages.send")).toBe("waiting")
  expect(await outcome("groups.delete")).toBe("waiting")
  // The server gives a Bot's computer half a minute of its own.
  expect(await outcome("connectors.models")).toBe("waiting")
})

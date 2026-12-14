import { assert, describe, it } from "@effect/vitest"
import { Story } from "effect/ui/testing"
import { App, routeLoads } from "./App.ts"
import * as C from "./commands.ts"
import { Message } from "./messages.ts"
import { initialModel, type Model } from "./model.ts"
import { AppRoute } from "./route.ts"

const props = {
  route: AppRoute.Home(),
  sessionId: "s1",
  theme: "system",
  listWidth: 340,
  mobile: false,
  t3: false,
} as const

/** A signed-in App on `route`, with nothing pending. */
export const signedIn = (route: AppRoute = AppRoute.Home(), f: (m: Model) => Model = (m) => m) => {
  const base = initialModel({ ...props, route })
  return Story.start(App, { ...props, route }).given(f({ ...base, boot: "signed-in", connection: "online" }))
}

describe("App session", () => {
  it("a session the server ended returns to sign-in and says why", () => {
    const s = signedIn().send(Message.EndedSession())
    assert.strictEqual(s.model.boot, "signed-out")
    assert.strictEqual(s.model.ui.toast?.text, "Your session ended. Sign in again.")
    s.expectExact(C.ExpireToast)
  })
})

describe("routeLoads", () => {
  it("an unknown conversation id loads it, and its failure shows Not found until the route changes", () => {
    const route = AppRoute.Conversation({ params: { conversationId: "c_nope" } })
    const s = signedIn(route)
    const loads = routeLoads(s.model)
    assert.deepStrictEqual(
      loads.map((c) => c.name),
      ["OpenConversation"],
    )
    s.send(Message.FailedLoad({ id: "c_nope" }))
    assert.strictEqual(s.model.ui.missing, "c_nope")
    s.send(Message.ChangedRoute({ route: AppRoute.Home() }))
    assert.isNull(s.model.ui.missing)
  })

  it("loads nothing before sign-in", () => {
    const route = AppRoute.Conversation({ params: { conversationId: "c_1" } })
    assert.deepStrictEqual(routeLoads({ ...signedIn(route).model, boot: "signed-out" }), [])
  })
})

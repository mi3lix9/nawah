import { assert, describe, it } from "@effect/vitest"
import { Story } from "effect/ui/testing"
import { App } from "./App.ts"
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

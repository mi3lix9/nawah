import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import type { Model } from "../../app/model.ts"
import { dayLabel } from "../../app/select.ts"
import { ackComposers } from "../conversation/editor.testing.ts"
import { inRoom, msg, props, route } from "../conversation/frame.testing.ts"

// The thread beside a Room: a card with the root, a "N replies" chip, and the composer with "Also send to room".
const DAY = 86_400_000
const root = msg({ id: "m1", seq: 1, body: "release plan", replyCount: 2, createdAt: 10 * DAY })
const withReplies = (replies: ReadonlyArray<ReturnType<typeof msg>>): Model => {
  const m = inRoom({ ui: { threadRootId: "m1" }, messages: [root] })
  return { ...m, store: { ...m.store, threads: { m1: replies } } }
}
const panel = HtmlLocator.role("complementary", { name: "Thread" })
const inPanel = (l: Locator.Locator) => Locator.inside(panel, l)
const also = inPanel(HtmlLocator.role("checkbox", { name: "Also send to room" }))

describe("thread panel beside a Room", () => {
  it.effect("'Also send to room' sits in the composer pill and toggles", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      ackComposers(s, withReplies([]))
      s.expect(also).toBeChecked(false)
      s.click(also)
      s.expect(also).toBeChecked()
      s.click(also)
      s.expect(also).toBeChecked(false)
    }),
  )

  it.effect("the root has its day; the replies chip; a reply on the root's day gets no second day chip", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(App, { ...props, route })
      const label = dayLabel(root.createdAt, Date.now())
      ackComposers(
        s,
        withReplies([msg({ id: "r1", seq: 2, body: "same day", threadRootId: "m1", createdAt: 10 * DAY + 60_000 })]),
      )
      s.expect(
        Locator.inside(HtmlLocator.role("list", { name: "Root message" }), Locator.text(label, { exact: true })),
      ).toExist()
      const replies = HtmlLocator.role("list", { name: "Replies" })
      s.expect(Locator.inside(replies, Locator.text("1 reply", { exact: true }))).toExist()
      s.expect(Locator.inside(replies, Locator.text(label, { exact: true }))).toBeAbsent()
      // A reply on a later day does get its day.
      const later = dayLabel(12 * DAY, Date.now())
      ackComposers(s, withReplies([msg({ id: "r2", seq: 3, body: "later", threadRootId: "m1", createdAt: 12 * DAY })]))
      s.expect(Locator.inside(replies, Locator.text(later, { exact: true }))).toExist()
    }),
  )
})

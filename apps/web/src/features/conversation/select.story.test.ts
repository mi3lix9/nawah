// Select messages, Telegram-style (SPEC decision 13): the update side.
import { assert, describe, it } from "@effect/vitest"
import { Story } from "effect/ui/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { inRoom, msg, props, route } from "./frame.testing.ts"
import { activeSelection, selectedMessages } from "./select.ts"
import { permitted } from "../../app/permissions.testing.ts"

const messages = [
  msg({ id: "m1", seq: 1, body: "first", createdAt: Date.UTC(2026, 0, 1, 9, 5) }),
  msg({ id: "m2", seq: 2, body: "from Cy", authorId: "p_cy", createdAt: Date.UTC(2026, 0, 1, 9, 6) }),
  msg({ id: "m3", seq: 3, body: "third", createdAt: Date.UTC(2026, 0, 1, 9, 7) }),
  msg({ id: "a1", seq: 4, kind: "approval", ref: "ap1" }),
]
const asMember = (m: Model): Model => {
  const g = m.store.groups["g1"]!
  return {
    ...m,
    store: { ...m.store, groups: permitted({ g1: { ...g, me: { ...g.me, role: "member" } } }) },
  }
}
const picked = (s: { model: Model }) => s.model.ui.selecting?.ids
const start = (m: Model = inRoom({ messages })) => Story.start(App, { ...props, route }).given(m)
const ran = (s: { pending: ReadonlyArray<{ command: { name: string; args: unknown } }> }, name: string) =>
  s.pending.filter((p) => p.command.name === name).map((p) => p.command.args)

describe("select messages", () => {
  it("Select starts selection in that flow with that message; a click toggles; none left ends it", () => {
    const s = start()
    s.send(Message.OpenedMessageMenu({ messageId: "m1", pane: "main" }))
    s.resolve(C.LoadReadBy, Message.Ignored())
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    assert.deepStrictEqual(s.model.ui.selecting, { pane: "main", where: "c1", ids: ["m1"] })
    assert.isNull(s.model.ui.menuFor)
    s.send(Message.ToggledSelected({ messageId: "m2" }))
    assert.deepStrictEqual(s.model.ui.selecting?.ids, ["m1", "m2"])
    s.send(Message.ToggledSelected({ messageId: "m1" }))
    s.send(Message.ToggledSelected({ messageId: "m2" }))
    assert.isNull(s.model.ui.selecting)
  })

  it("approvals can't be selected or toggled in", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "a1", pane: "main" }))
    assert.isNull(s.model.ui.selecting)
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    s.send(Message.ToggledSelected({ messageId: "a1" }))
    assert.deepStrictEqual(picked(s), ["m1"])
  })

  it("Cancel, Esc and leaving the conversation end selection", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    s.send(Message.ClickedCancelSelect())
    assert.isNull(s.model.ui.selecting)
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    s.send(Message.PressedEscape())
    assert.isNull(s.model.ui.selecting)
    assert.deepStrictEqual(s.pending, [])
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    s.send(Message.ChangedRoute({ route: AppRoute.Room({ params: { groupId: "g1", roomId: "r2" } }) }))
    assert.isNull(s.model.ui.selecting)
  })

  it("selected messages come oldest first, whatever order they were picked in", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "m3", pane: "main" }))
    s.send(Message.ToggledSelected({ messageId: "m1" }))
    assert.deepStrictEqual(
      selectedMessages(s.model).map((m) => m.id),
      ["m1", "m3"],
    )
  })

  it("Copy puts 'Name, time:' and each text on the clipboard and ends selection", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "m2", pane: "main" }))
    s.send(Message.ToggledSelected({ messageId: "m1" }))
    s.send(Message.ClickedCopySelected())
    assert.isNull(s.model.ui.selecting)
    const [args] = ran(s, "CopyText") as Array<{ text: string }>
    assert.match(args!.text, /^Ali, .+:\nfirst\n\nCy, .+:\nfrom Cy$/)
  })

  it("Delete asks once, then deletes each message one by one; selection ends only when it worked", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "m3", pane: "main" }))
    s.send(Message.ToggledSelected({ messageId: "m1" }))
    s.send(Message.ClickedDeleteSelected())
    assert.strictEqual(s.model.ui.sheet?._tag, "DeleteMessages")
    assert.deepStrictEqual(ran(s, "DeleteMessages"), [])
    s.send(Message.ConfirmedDeleteMessages({ ids: ["m1", "m3"] }))
    assert.isNull(s.model.ui.sheet)
    assert.deepStrictEqual(picked(s), ["m3", "m1"])
    assert.deepStrictEqual(ran(s, "DeleteMessages"), [{ ids: ["m1", "m3"] }])
    s.resolve(C.DeleteMessages, Message.DeletedMessages())
    assert.isNull(s.model.ui.selecting)
  })

  it("a failed Delete keeps the selection", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    s.send(Message.ConfirmedDeleteMessages({ ids: ["m1"] }))
    s.resolve(C.DeleteMessages, Message.Failed({ reason: "offline" }))
    assert.deepStrictEqual(picked(s), ["m1"])
  })

  it("a plain member can't delete someone else's message: Delete does nothing", () => {
    const s = start(asMember(inRoom({ messages })))
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    s.send(Message.ToggledSelected({ messageId: "m2" }))
    s.send(Message.ClickedDeleteSelected())
    assert.isNull(s.model.ui.sheet)
  })

  it("Forward opens the picker (show names by default), sends one call oldest first, opens the target", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "m3", pane: "main" }))
    s.send(Message.ToggledSelected({ messageId: "m1" }))
    s.send(Message.ClickedForward({ messageIds: selectedMessages(s.model).map((m) => m.id) }))
    const sheet = s.model.ui.sheet
    assert.strictEqual(sheet?._tag, "Forward")
    assert.isTrue(sheet?._tag === "Forward" && !sheet.hideSender)
    s.send(Message.ToggledHideSender({ hide: true }))
    s.send(Message.PickedForwardTarget({ conversationId: "c2" }))
    assert.isNull(s.model.ui.sheet)
    assert.deepStrictEqual(picked(s), ["m3", "m1"])
    const [args] = ran(s, "Forward") as Array<{
      messageIds: Array<string>
      toConversationId: string
      hideSender: boolean
      clientId: string
    }>
    assert.deepStrictEqual(args!.messageIds, ["m1", "m3"])
    assert.strictEqual(args!.toConversationId, "c2")
    assert.isTrue(args!.hideSender)
    assert.isAtLeast(args!.clientId.length, 8)
    s.resolve(C.Forward, Message.OpenedConversation({ conversationId: "c2" }))
    assert.isNull(s.model.ui.selecting)
  })

  it("a failed Forward keeps the selection", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    s.send(Message.ClickedForward({ messageIds: ["m1"] }))
    s.send(Message.PickedForwardTarget({ conversationId: "c2" }))
    s.resolve(C.Forward, Message.Failed({ reason: "offline" }))
    assert.deepStrictEqual(picked(s), ["m1"])
  })

  it("a message deleted live leaves the selection; Forward sends only what's still there; none left ends it", () => {
    const s = start()
    s.send(Message.ClickedSelect({ messageId: "m1", pane: "main" }))
    s.send(Message.ToggledSelected({ messageId: "m3" }))
    s.send(Message.ClickedForward({ messageIds: ["m1", "m3"] }))
    s.send(Message.Upserted({ message: { ...messages[0]!, deletedAt: 1 } }))
    assert.deepStrictEqual(
      selectedMessages(s.model).map((m) => m.id),
      ["m3"],
    )
    s.send(Message.PickedForwardTarget({ conversationId: "c2" }))
    const [args] = ran(s, "Forward") as Array<{ messageIds: Array<string> }>
    assert.deepStrictEqual(args!.messageIds, ["m3"])
    s.resolve(C.Forward, Message.Ignored())
    s.send(Message.Upserted({ message: { ...messages[2]!, deletedAt: 1 } }))
    assert.isNull(activeSelection(s.model))
  })

  it("a thread selection ends when the pane shows another thread: Delete does nothing and Esc closes the thread", () => {
    const replies = [msg({ id: "x1", seq: 1, body: "in X", threadRootId: "m1" } as never)]
    const base = inRoom({ messages, ui: { threadRootId: "m1" } })
    const s = start({ ...base, store: { ...base.store, threads: { m1: replies, m3: [] } } })
    s.send(Message.ClickedSelect({ messageId: "x1", pane: "thread" }))
    assert.deepStrictEqual(activeSelection(s.model)?.ids, ["x1"])
    s.send(Message.ClickedBotThread({ rootId: "m3" }))
    s.resolve(C.OpenThread, Message.Ignored())
    assert.strictEqual(s.model.ui.threadRootId, "m3")
    assert.isNull(activeSelection(s.model))
    assert.deepStrictEqual(selectedMessages(s.model), [])
    s.send(Message.ClickedDeleteSelected())
    assert.isNull(s.model.ui.sheet)
    s.send(Message.PressedEscape())
    assert.isNull(s.model.ui.threadRootId)
  })

  it("Forward from one message's menu forwards that message, keeping names", () => {
    const s = start()
    s.send(Message.ClickedForward({ messageIds: ["m2"] }))
    s.send(Message.PickedForwardTarget({ conversationId: "c2" }))
    const [args] = ran(s, "Forward") as Array<{ messageIds: Array<string>; hideSender: boolean }>
    assert.deepStrictEqual(args!.messageIds, ["m2"])
    assert.isFalse(args!.hideSender)
  })
})

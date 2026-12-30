import { assert, describe, it } from "@effect/vitest"
import type { PushNotice } from "@nawah/contracts"
import { noticeRead } from "./pushNotice.ts"
import { emptyStore, type Store } from "./store.ts"

const chat = (unread: boolean, last: string) => ({
  type: "conversation",
  conversation: { id: "c_1" },
  unread,
  lastMessage: { id: last },
})
const store = (patch: object) => ({ ...emptyStore, ...patch }) as unknown as Store
const notice = (patch: object = {}) =>
  ({ conversationId: "c_1", threadRootId: null, messageId: "m_5", approvalId: null, ...patch }) as unknown as PushNotice

describe("a notification that was read", () => {
  it("a chat: when it isn't unread, and the store has heard of the message", () => {
    assert.isTrue(noticeRead(store({ home: [chat(false, "m_5")] }), notice()))
    assert.isTrue(noticeRead(store({ home: [chat(false, "m_7")] }), notice()))
    assert.isFalse(noticeRead(store({ home: [chat(true, "m_5")] }), notice()))
    // The phone was asleep: it still thinks everything was read, up to an older message.
    assert.isFalse(noticeRead(store({ home: [chat(false, "m_4")] }), notice()))
    assert.isFalse(noticeRead(store({}), notice()))
  })

  it("a Room, by itself and not by its Group", () => {
    const groups = (unread: boolean) => ({ g_1: { rooms: [{ room: { conversationId: "c_1" }, unread }] } })
    const messages = { c_1: [{ id: "m_5" }] }
    assert.isTrue(noticeRead(store({ groups: groups(false), messages }), notice()))
    assert.isFalse(noticeRead(store({ groups: groups(true), messages }), notice()))
    assert.isFalse(noticeRead(store({ groups: groups(false) }), notice()))
  })

  it("a channel, which is no row of the chat list", () => {
    const channels = (unreadPosts: number) => ({
      channels: { ch_1: { channel: { conversationId: "c_1" }, unreadPosts, lastPost: { id: "m_5" } } },
    })
    assert.isTrue(noticeRead(store(channels(0)), notice()))
    assert.isFalse(noticeRead(store(channels(1)), notice()))
  })

  it("a Thread: reading its chat isn't reading it", () => {
    const n = notice({ threadRootId: "m_1" })
    const threads = { m_1: [{ id: "m_5" }] }
    assert.isFalse(noticeRead(store({ home: [chat(false, "m_9")] }), n))
    assert.isFalse(noticeRead(store({ threads, threadUnread: { m_1: true } }), n))
    assert.isTrue(noticeRead(store({ threads, threadUnread: { m_1: false } }), n))
  })

  it("an approval: once its Inbox item is read, whatever the chat says", () => {
    const n = notice({ approvalId: "ap_1", messageId: null })
    const inbox = (readAt: number | null) => ({ inbox: [{ approvalId: "ap_1", readAt }], home: [chat(false, "m_9")] })
    assert.isFalse(noticeRead(store(inbox(null)), n))
    assert.isTrue(noticeRead(store(inbox(1)), n))
  })
})

import { emptyStore } from "@nawah/client"
import { OPEN_RULES } from "@nawah/contracts"
import { expect, test } from "one/test"
import type { Ui } from "../src/app/ui.ts"
import { makeSender } from "../src/features/conversation/composer/sender.ts"
import type { Session } from "../src/session/session.ts"

let ui = { sentCounts: {} } as unknown as Ui
const getUi = () => ui
const setUi = (patch: Partial<Ui> | ((u: Ui) => Partial<Ui>)) =>
  void (ui = { ...ui, ...(typeof patch === "function" ? patch(ui) : patch) })
let opened: Promise<unknown> = Promise.resolve()
const { submitDraft, sendText, sendSticker, sendContent, retrySend, discardSend, editSend } = makeSender({
  get: getUi,
  set: setUi,
  focus: () => {},
  usedSticker: () => {},
  sent: () => {},
  opened: () => opened,
  release: (uri) => URL.revokeObjectURL(uri),
  holds: () => false,
  refused: () => {},
})

const wait = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))
/** Waits for what must come, however busy the machine is; what never comes, the expectation after it names. */
const comes = async (f: () => boolean) => {
  for (const end = Date.now() + 5000; !f() && Date.now() < end;) await wait(5)
}
const CHAT = "c_room"
type Payload = Record<string, unknown> & { readonly clientId: string; readonly body: string }

/** A server that notes what it is sent. `answer` may refuse, or take its time. */
const server = (o: { answer?: (p: Payload) => Promise<void> | void; upload?: () => Promise<void> } = {}) => {
  const got: Array<Payload> = []
  let store = { ...emptyStore, server: { app: "nawah", name: null, rules: OPEN_RULES, needsSetup: false } as never }
  let n = 0
  const state = { connection: "online" }
  const session = {
    getState: () => ({ store, connection: state.connection }),
    update: (f: (s: typeof store) => typeof store) => void (store = f(store)),
    upload: async () => {
      await o.upload?.()
      return { id: `md_${n++}` }
    },
    call: async (tag: string, p: Payload) => {
      if (tag !== "messages.send") throw new Error(tag)
      got.push(p)
      await o.answer?.(p)
      return {
        id: `m_${n++}`,
        conversationId: p.conversationId,
        threadRootId: p.threadRootId,
        authorId: "p_me",
        body: p.body,
        seq: n,
        createdAt: Date.now(),
        deletedAt: null,
        stickers: [],
        reactions: [],
        content: null,
      }
    },
  } as unknown as Session
  return { session, got, state }
}
const fresh = () =>
  setUi({
    drafts: {},
    pending: {},
    replyingTo: {},
    internalNote: {},
    linkDismissed: {},
    stickerPicks: {},
    channelTopic: {},
    alsoSendToRoom: false,
  })
const photo = () => ({
  key: "a",
  uri: URL.createObjectURL(new Blob(["x"], { type: "image/png" })),
  name: "a.png",
  type: "image/png",
  size: 1,
  kind: "image" as const,
})
const pending = () => Object.values(getUi().pending)

test("an internal note stays one, whatever it carries", async () => {
  fresh()
  const s = server()
  setUi({ internalNote: { [CHAT]: true } })
  const place = { latitude: 1, longitude: 2, title: null, address: null }
  sendContent(s.session, CHAT, { content: { _tag: "location", location: place } }, "")
  sendContent(s.session, CHAT, { files: [photo()] }, "for us only")
  sendSticker(s.session, CHAT, { id: "s_1", name: "ok", tags: ["🙂"], packId: "k_1" } as never)
  setUi({ drafts: { [CHAT]: "words" } })
  submitDraft(s.session, CHAT)
  sendText(s.session, CHAT, "Yes, do it")
  await comes(() => s.got.length === 5)
  expect(s.got.length).toBe(5)
  expect(s.got.every((p) => p.visibility === "internal")).toBe(true)
})

test("cancelled while its photo goes up, it is never sent, also when it is put back meanwhile", async () => {
  fresh()
  const s = server({ upload: () => wait(60) })
  sendContent(s.session, CHAT, { files: [photo()] }, "")
  await wait(20)
  const { back } = discardSend(pending()[0]!.clientId)
  await wait(10)
  back()
  await wait(120)
  expect(s.got.length).toBe(0)
  expect(pending().map((p) => p.failed)).toEqual([true])
})

test("the parts of a long text go in order, one after another, with the same options", async () => {
  fresh()
  let under = 0
  let most = 0
  const s = server({
    answer: async (p) => {
      most = Math.max(most, ++under)
      // The first is the slowest.
      await wait(p.body.startsWith("first") ? 60 : 5)
      under--
    },
  })
  setUi({
    drafts: { "t:m_root": `first ${"word ".repeat(3300)}last` },
    replyingTo: { "t:m_root": "m_9" },
    internalNote: { "t:m_root": true },
    alsoSendToRoom: true,
  })
  s.session.update((x) => ({ ...x, messages: { [CHAT]: [{ id: "m_root", conversationId: CHAT } as never] } }))
  submitDraft(s.session, "t:m_root", true)
  await comes(() => pending().length === 0)
  expect(s.got.length).toBe(3)
  expect(most).toBe(1)
  expect(s.got[0]!.body.startsWith("first")).toBe(true)
  expect(s.got[2]!.body.endsWith("last")).toBe(true)
  expect(s.got.map((p) => [p.replyToId, p.visibility, p.alsoSentToRoom])).toEqual(
    Array.from({ length: 3 }, () => ["m_9", "internal", true]),
  )
})

test("a part that is refused holds the ones after it; sending a later one again starts with it", async () => {
  fresh()
  let refuse = true
  const s = server({
    answer: () => {
      if (refuse) throw Object.assign(new Error("No"), { _tag: "Forbidden" })
    },
  })
  setUi({ drafts: { [CHAT]: `first ${"word ".repeat(1700)}last` } })
  submitDraft(s.session, CHAT, true)
  await comes(() => pending().every((p) => p.failed))
  expect(s.got.length).toBe(1)
  expect(pending().map((p) => p.failed)).toEqual([true, true])
  refuse = false
  await retrySend(s.session, pending()[1]!.clientId)
  expect(s.got.slice(1).map((p) => p.body.slice(-4) === "last")).toEqual([false, true])
  expect(pending()).toEqual([])
})

test("Edit gives a failed message back as it was written: note, topic, room, reply and a preview taken off", async () => {
  fresh()
  const s = server({
    answer: () => {
      throw Object.assign(new Error("No"), { _tag: "Invalid" })
    },
  })
  const url = "https://a.example/x"
  setUi({
    drafts: { [CHAT]: `see ${url}` },
    internalNote: { [CHAT]: true },
    channelTopic: { [CHAT]: "tp_1" },
    linkDismissed: { [CHAT]: [url] },
    replyingTo: { [CHAT]: "m_3" },
  })
  submitDraft(s.session, CHAT)
  await comes(() => pending()[0]?.failed === true)
  setUi({ internalNote: { [CHAT]: false }, channelTopic: { [CHAT]: null } })
  editSend(pending()[0]!.clientId)
  const ui = getUi()
  expect(ui.drafts[CHAT]).toBe(`see ${url}`)
  expect(ui.internalNote[CHAT]).toBe(true)
  expect(ui.channelTopic[CHAT]).toBe("tp_1")
  expect(ui.linkDismissed[CHAT]).toEqual([url])
  expect(ui.replyingTo[CHAT]).toBe("m_3")
  setUi({ pending: {}, drafts: { "t:m_root": "for all" }, alsoSendToRoom: true })
  s.session.update((x) => ({ ...x, messages: { [CHAT]: [{ id: "m_root", conversationId: CHAT } as never] } }))
  submitDraft(s.session, "t:m_root")
  await comes(() => pending()[0]?.failed === true)
  editSend(pending()[0]!.clientId)
  expect(getUi().alsoSendToRoom).toBe(true)
})

test("words for the team joined to words for everyone stay with the team", async () => {
  fresh()
  const s = server({
    answer: () => {
      throw Object.assign(new Error("No"), { _tag: "Invalid" })
    },
  })
  setUi({ drafts: { [CHAT]: "to the customer" } })
  submitDraft(s.session, CHAT)
  await comes(() => pending()[0]?.failed === true)
  setUi({ drafts: { [CHAT]: "he never pays" }, internalNote: { [CHAT]: true } })
  editSend(pending()[0]!.clientId)
  expect(getUi().internalNote[CHAT]).toBe(true)
})

test("a post against the server's rules offers its words back, also those under a photo", async () => {
  fresh()
  const s = server({
    answer: () => {
      throw Object.assign(new Error("This breaks the server's rules. Change it and try again."), {
        _tag: "AgainstRules",
      })
    },
  })
  setUi({ drafts: { [CHAT]: "a bad word" } })
  submitDraft(s.session, CHAT)
  await comes(() => pending()[0]?.failed === true)
  expect(pending()[0]!.againstRules).toBe(true)
  expect(pending()[0]!.tried).toBe(false)
  editSend(pending()[0]!.clientId)
  expect(getUi().drafts[CHAT]).toBe("a bad word")
  expect(pending().length).toBe(0)

  fresh()
  sendContent(s.session, CHAT, { files: [photo()] }, "bad caption")
  await comes(() => pending()[0]?.failed === true)
  editSend(pending()[0]!.clientId)
  const back = getUi().filesBack!
  expect(back.key).toBe(CHAT)
  expect(back.caption).toBe("bad caption")
  expect(pending().length).toBe(0)
  // The photo wasn't let go of.
  expect((await fetch(back.files[0]!.uri)).ok).toBe(true)
  setUi({ filesBack: null })
})

test("a message the server may have can't be taken back to be changed: that would make two", async () => {
  fresh()
  const s = server({
    answer: () => {
      throw Object.assign(new Error("gone"), { _tag: "Offline" })
    },
  })
  setUi({ drafts: { [CHAT]: "did it arrive" } })
  submitDraft(s.session, CHAT)
  await comes(() => pending()[0]?.waiting === true)
  const p = pending()[0]!
  expect(p.waiting).toBe(true)
  editSend(p.clientId)
  expect(pending().length).toBe(1)
  expect(getUi().drafts[CHAT]).toBe("")
  // Never asked, never there: that one can.
  fresh()
  s.state.connection = "offline"
  setUi({ drafts: { [CHAT]: "still here" } })
  submitDraft(s.session, CHAT)
  await comes(() => pending().length === 1)
  editSend(pending()[0]!.clientId)
  expect(getUi().drafts[CHAT]).toBe("still here")
})

test("a sent file's address is let go of", async () => {
  fresh()
  const s = server()
  const f = photo()
  sendContent(s.session, CHAT, { files: [f] }, "")
  await comes(() => pending().length === 0)
  // It is let go of a moment after.
  await wait(400)
  expect(pending()).toEqual([])
  expect(
    await fetch(f.uri).then(
      () => "still there",
      () => "gone",
    ),
  ).toBe("gone")
})

test("a message from before a restart waits for its files to have addresses again", async () => {
  fresh()
  const s = server()
  let open = () => {}
  opened = new Promise<void>((r) => (open = r))
  const f = photo()
  const kept = { clientId: "old-1", conversationId: CHAT, body: "", threadRootId: null, alsoSentToRoom: false }
  setUi({
    pending: {
      "old-1": { ...kept, replyToId: null, failed: false, waiting: true, files: [{ ...f, uri: "" }] } as never,
    },
  })
  void retrySend(s.session, "old-1")
  await wait(20)
  setUi((u) => ({ pending: { "old-1": { ...u.pending["old-1"]!, files: [f] } } }))
  open()
  opened = Promise.resolve()
  await comes(() => pending().length === 0)
  expect(s.got.length).toBe(1)
  expect(pending()).toEqual([])
})

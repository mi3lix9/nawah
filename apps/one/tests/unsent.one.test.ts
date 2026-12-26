import { expect, test } from "one/test"
import { enterAccount, leaveAccount, onForgetAccount } from "../src/session/account.ts"
import { makeUnsent, readUnsent, type Unsent, writeUnsent } from "../src/features/conversation/composer/unsentText.ts"

const NONE: Unsent = {
  drafts: {},
  stickerPicks: {},
  replyingTo: {},
  linkDismissed: {},
  internalNote: {},
  pending: {},
}
const file = { key: "a", uri: "blob:1", name: "a.jpg", type: "image/jpeg", size: 3, kind: "image" as const }
const message = (clientId: string, more = {}) => ({
  clientId,
  conversationId: "c_1",
  body: "hello",
  threadRootId: null,
  alsoSentToRoom: false,
  replyToId: null,
  failed: false,
  ...more,
})

test("text, its reply and its messages come back; an emptied draft and a message being changed don't", () => {
  const text = writeUnsent({
    ...NONE,
    drafts: { c_1: "half a tho", c_2: "", "e:m_1": "an edit", "t:m_2": "in a thread" },
    replyingTo: { c_1: "m_9", "e:m_1": "m_3" },
    linkDismissed: { c_2: ["https://a.example"], c_1: ["https://b.example"] },
    pending: { x: message("x") },
  })
  const back = readUnsent(text)!
  expect(back.drafts).toEqual({ c_1: "half a tho", "t:m_2": "in a thread" })
  expect(back.replyingTo).toEqual({ c_1: "m_9" })
  expect(back.linkDismissed).toEqual({ c_1: ["https://b.example"] })
  expect(back.pending.x!.body).toBe("hello")
})

test("a message on its way when the app closed waits to be sent again; one the server refused stays refused", () => {
  const back = readUnsent(
    writeUnsent({ ...NONE, pending: { x: message("x"), y: message("y", { failed: true, error: "No" }) } }),
  )!
  expect(back.pending.x!.waiting).toBe(true)
  expect(back.pending.x!.failed).toBe(false)
  expect(back.pending.y!.failed).toBe(true)
  expect(back.pending.y!.error).toBe("No")
})

test("the address of a file is of this run only, and is asked for again", () => {
  const back = readUnsent(writeUnsent({ ...NONE, pending: { x: message("x", { files: [file], progress: 0.7 }) } }))!
  expect(back.pending.x!.files![0]!.uri).toBe("")
  expect(back.pending.x!.files![0]!.name).toBe("a.jpg")
  expect(back.pending.x!.progress).toBe(0)
})

test("nothing to keep is nothing kept, and what can't be read is nothing", () => {
  expect(writeUnsent(NONE)).toBe(null)
  expect(writeUnsent({ ...NONE, drafts: { c_1: "  " } })).toBe(null)
  expect(readUnsent(null)).toBe(null)
  expect(readUnsent("{")).toBe(null)
  expect(readUnsent('{"v":9}')).toBe(null)
  expect(readUnsent('{"v":1,"drafts":4}')).toBe(null)
})

test("each account has its own; signing out takes it, a session that ended doesn't", async () => {
  const disk = new Map<string, string>()
  const stored = new Map<string, string>([["x/a", "photo"]])
  let ui = NONE
  onForgetAccount(() => (ui = NONE))
  const unsent = makeUnsent({
    read: (k) => disk.get(k) ?? null,
    write: (k, v) => void (v === null ? disk.delete(k) : disk.set(k, v)),
    get: () => ui,
    set: (f) => (ui = { ...ui, ...f(ui) }),
    files: {
      keep: async (id) => void stored.set(id, "photo"),
      open: async (id) => (stored.has(id) ? `blob:${id}` : null),
      drop: async (id) => void stored.delete(id),
    },
  })
  enterAccount("ali")
  ui = { ...ui, drafts: { c_1: "mine" }, pending: { x: message("x", { files: [file] }) } }
  unsent.save()
  enterAccount("sara")
  expect(ui.drafts).toEqual({})
  ui = { ...ui, drafts: { c_1: "hers" } }
  unsent.save()
  enterAccount("ali")
  await Promise.resolve()
  await unsent.opened()
  expect(ui.drafts).toEqual({ c_1: "mine" })
  expect(ui.pending.x!.files![0]!.uri).toBe("blob:x/a")
  leaveAccount()
  enterAccount("ali")
  expect(ui.drafts).toEqual({})
  expect(stored.has("x/a")).toBe(false)
  enterAccount("sara")
  expect(ui.drafts).toEqual({ c_1: "hers" })
})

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
  visibility: null,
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

const wait = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))
/** A copy takes as long as the machine needs; one that never comes fails. */
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await wait(10)
}
const has = async (d: { readonly files: ReadonlyMap<string, unknown> }, ...ids: ReadonlyArray<string>) => {
  const now = () => [...d.files.keys()]
  await until(() => now().join() === ids.join())
  expect(now()).toEqual([...ids])
}

/** A device, and the tabs of the app open on it. They share the account module, so all of them follow a sign-in. */
const device = (o: { size?: number; room?: number; slow?: number } = {}) => {
  const disk = new Map<string, string>()
  const files = new Map<string, string>()
  const said: Array<string> = []
  const tab = () => {
    let ui = NONE
    // As in the app: what was in memory goes, and that is a change like any other.
    onForgetAccount(() => {
      ui = NONE
      unsent.save()
    })
    const released: Array<string> = []
    const unsent = makeUnsent({
      read: (k) => disk.get(k) ?? null,
      write: (k, v) => {
        if (v === null) return disk.delete(k) || true
        let all = 0
        for (const [key, text] of disk) if (key !== k) all += text.length
        if (all + v.length > (o.size ?? Infinity)) return false
        disk.set(k, v)
        return true
      },
      keys: () => [...disk.keys()],
      get: () => ui,
      set: (f) => {
        ui = { ...ui, ...f(ui) }
        unsent.save()
      },
      files: {
        keep: async (id, uri, room) => {
          await wait(o.slow ?? 0)
          if (1000 > room) return false
          files.set(id, uri)
          return true
        },
        open: async (id) => (files.has(id) ? `blob:again/${id}` : null),
        drop: async (id) => void files.delete(id),
        list: async () => [...files.keys()].map((id) => ({ id, size: 1000 })),
      },
      release: (uri) => released.push(uri),
      full: () => said.push("full"),
      onceMs: 10,
      ...(o.room ? { room: o.room } : {}),
    })
    return {
      unsent,
      released,
      ui: () => ui,
      change: (f: (u: Unsent) => Partial<Unsent>) => {
        ui = { ...ui, ...f(ui) }
        unsent.save()
      },
    }
  }
  return { disk, files, said, tab }
}
let someone = 0
const signIn = (name: string) => {
  const id = `${name}-${someone}`
  enterAccount(id)
  return id
}
const failed = (id: string, more = {}) => message(id, { failed: true, error: "No", ...more })

test("someone else signing in after a session ended doesn't take what the first one didn't send", async () => {
  someone++
  const d = device()
  const t = d.tab()
  signIn("ali")
  t.change(() => ({ drafts: { c_1: "mine" }, pending: { x: failed("x", { files: [file] }) } }))
  await wait(30)
  signIn("sara")
  expect(t.ui().drafts).toEqual({})
  t.change(() => ({ drafts: { c_1: "hers" } }))
  await wait(30)
  signIn("ali")
  await t.unsent.opened()
  expect(t.ui().drafts).toEqual({ c_1: "mine" })
  expect(t.ui().pending.x!.files![0]!.uri).toBe("blob:again/x/a")
})

test("signing out leaves nothing of anybody, also a file that is just being copied", async () => {
  someone++
  const d = device({ slow: 30 })
  const t = d.tab()
  signIn("ali")
  t.change(() => ({ drafts: { c_1: "mine" }, pending: { x: failed("x", { files: [file] }) } }))
  await wait(5)
  signIn("sara")
  t.change(() => ({ drafts: { c_1: "hers" }, pending: { y: failed("y", { files: [file] }) } }))
  await wait(5)
  leaveAccount()
  await wait(150)
  expect([...d.disk.keys()].filter((k) => k.startsWith("unsent."))).toEqual([])
  expect([...d.files.keys()]).toEqual([])
})

test("leaving with nobody signed in clears what an ended session left", async () => {
  someone++
  const d = device()
  d.disk.set("unsent.p_old", writeUnsent({ ...NONE, pending: { x: failed("x", { files: [file] }) } })!)
  d.files.set("x/a", "blob:1")
  d.tab()
  leaveAccount()
  await wait(20)
  expect(d.disk.has("unsent.p_old")).toBe(false)
  expect(d.files.size).toBe(0)
})

test("a second tab writes nothing once the first signed out", async () => {
  someone++
  const d = device()
  const one = d.tab()
  signIn("ali")
  one.change(() => ({ drafts: { c_1: "mine" } }))
  // What a sign-out in another tab does to the device.
  const other = d.disk
  for (const k of [...other.keys()]) if (k.startsWith("unsent.")) other.delete(k)
  other.set("left", "another tab")
  one.change(() => ({ drafts: { c_1: "mine too" }, pending: { x: failed("x", { files: [file] }) } }))
  await wait(40)
  expect([...d.disk.keys()].filter((k) => k.startsWith("unsent."))).toEqual([])
  expect(d.files.size).toBe(0)
})

test("two tabs keep each other's text and messages", async () => {
  someone++
  const d = device()
  const [a, b] = [d.tab(), d.tab()]
  signIn("ali")
  a.change((u) => ({ drafts: { ...u.drafts, c_1: "from a" }, pending: { ...u.pending, x: failed("x") } }))
  b.change((u) => ({ drafts: { ...u.drafts, c_2: "from b" }, pending: { ...u.pending, y: failed("y") } }))
  a.change((u) => ({ drafts: { ...u.drafts, c_3: "again" } }))
  const kept = readUnsent([...d.disk].find(([k]) => k.startsWith("unsent."))![1])!
  expect(kept.drafts).toEqual({ c_1: "from a", c_2: "from b", c_3: "again" })
  expect(Object.keys(kept.pending).sort()).toEqual(["x", "y"])
  // Heard of, they show here too; taken back there, they go here.
  a.unsent.heard()
  expect(a.ui().drafts.c_2).toBe("from b")
  expect(Object.keys(a.ui().pending).sort()).toEqual(["x", "y"])
  b.change((u) => ({ drafts: { ...u.drafts, c_2: "" }, pending: { y: u.pending.y! } }))
  b.unsent.heard()
  b.change(() => ({ pending: {} }))
  a.unsent.heard()
  expect(a.ui().drafts.c_2 ?? "").toBe("")
  expect(Object.keys(a.ui().pending)).toEqual([])
})

test("what I am writing here isn't replaced by what another tab says", async () => {
  someone++
  const d = device()
  const [a, b] = [d.tab(), d.tab()]
  signIn("ali")
  a.change(() => ({ drafts: { c_1: "one" } }))
  b.unsent.heard()
  b.change(() => ({ drafts: { c_1: "one, and more here" } }))
  a.unsent.heard()
  expect(a.ui().drafts.c_1).toBe("one, and more here")
})

test("on a full device a text that was sent doesn't come back, and it is said", async () => {
  someone++
  const d = device({ size: 330 })
  const t = d.tab()
  signIn("ali")
  t.change(() => ({ drafts: { c_1: "x".repeat(120) } }))
  expect(d.disk.size).toBe(1)
  // Sent: out of the drafts, and on its way with more around it than fits.
  t.change(() => ({
    drafts: { c_1: "" },
    pending: { x: message("x", { body: "x".repeat(120), more: "y".repeat(200) }) },
  }))
  expect([...d.disk.values()].join("").includes("xxx")).toBe(false)
  expect(d.said.length).toBe(1)
  expect(t.ui().pending.x!.body.length).toBe(120)
})

test("a file is only copied when its message doesn't go at once, and never past the limit", async () => {
  someone++
  const d = device({ room: 1500 })
  const t = d.tab()
  signIn("ali")
  t.change(() => ({ pending: { x: message("x", { files: [file] }) } }))
  t.change(() => ({ pending: {} }))
  await wait(40)
  expect(d.files.size).toBe(0)
  t.change(() => ({ pending: { y: message("y", { files: [file] }) } }))
  await has(d, "y/a")
  t.change((u) => ({ pending: { ...u.pending, z: failed("z", { files: [{ ...file, key: "b" }] }) } }))
  await until(() => d.said.length > 0)
  expect([...d.files.keys()]).toEqual(["y/a"])
  expect(d.said.length).toBe(1)
  // Its timer looks once more, and finds no room either.
  await wait(40)
  // Room again: the message in memory is kept after all.
  t.change((u) => ({ pending: { z: u.pending.z! } }))
  t.change((u) => ({ drafts: { ...u.drafts, c_9: "." } }))
  await has(d, "z/b")
})

test("a file that takes long is copied too when the clock is behind the timer", async () => {
  someone++
  const d = device()
  const t = d.tab()
  signIn("ali")
  const { now } = Date
  const at = now()
  Date.now = () => at
  try {
    t.change(() => ({ pending: { y: message("y", { files: [file] }) } }))
    await has(d, "y/a")
  } finally {
    Date.now = now
  }
})

test("files nobody's messages name are cleared away at the start", async () => {
  someone++
  const d = device()
  d.files.set("lost/a", "blob:0")
  d.files.set("x/a", "blob:1")
  d.disk.set("unsent.p_old", writeUnsent({ ...NONE, pending: { x: failed("x", { files: [file] }) } })!)
  d.tab()
  await until(() => !d.files.has("lost/a"))
  expect([...d.files.keys()]).toEqual(["x/a"])
})

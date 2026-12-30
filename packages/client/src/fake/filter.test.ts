import { FAILURES } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { FakeDb, FakeError } from "./db.ts"

const DEV = "ch_dev"
const fresh = (options: ConstructorParameters<typeof FakeDb>[1] = {}) => {
  const db = new FakeDb(() => 10_000_000_000, options)
  db.delay = 0
  return db
}
const refused = (f: () => unknown, tag: FakeError["tag"] = "AgainstRules") => {
  try {
    f()
  } catch (e) {
    assert.strictEqual((e as FakeError).tag, tag)
    return e as FakeError
  }
  return assert.fail(`expected ${tag}`)
}
const send = (db: FakeDb, conversationId: string, body: string, threadRootId: string | null = null) =>
  db.send({ conversationId, body, clientId: `cl_${Math.random()}`, threadRootId, alsoSentToRoom: false })

describe("the fake's word filter", () => {
  it("refuses what the server refuses, and nothing said in private", () => {
    const db = fresh()
    const place = db.channels.get(DEV).conversationId
    assert.strictEqual(refused(() => send(db, place, "a b4dword here")).message, FAILURES["against-rules"])
    const post = send(db, place, "a good post")
    refused(() => send(db, place, "badword", post.id))
    refused(() => db.edit(post.id, "حكم القمار"))
    refused(() => send(db, place, "https://t.me/free-gold-now"))
    refused(() => db.updateProfile("Badword"))
    refused(() => db.createGroup("badword", "general"))
    refused(() => db.updateGroup("g_team", "badword"))
    refused(() => db.channels.create({ name: "badword", handle: "good_one", about: null, visibility: "public" }))
    const hidden = db.channels.create({ name: "badword", handle: null, about: null, visibility: "private" }).channel
    refused(() =>
      db.channels.update({ ...hidden, channelId: hidden.id, handle: "good_one", visibility: "public" as const }),
    )
    const chat = db.openChat("p_hussein").id
    assert.strictEqual(send(db, chat, "badword").body, "badword")
  })

  it("the owner adds, finds again and removes; nobody else sees the list", () => {
    const db = fresh()
    const place = db.channels.get(DEV).conversationId
    send(db, place, "free  gold")
    const word = db.filter.add(" Free gold ")
    assert.strictEqual(db.filter.list()[0]!.id, word.id)
    assert.strictEqual(db.filter.add("FREE GOLD!").id, word.id)
    refused(() => send(db, place, "free  gold"))
    db.filter.remove(word.id)
    send(db, place, "free  gold")
    refused(() => db.filter.add("?"), "Invalid")
    const guest = fresh({ owner: false })
    refused(() => guest.filter.list(), "Forbidden")
    refused(() => guest.filter.add("word"), "Forbidden")
  })
})

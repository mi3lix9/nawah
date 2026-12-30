import { assert, describe, it } from "@effect/vitest"
import { parityIssues, setLocale } from "@nawah/ui/i18n"
import type { Message } from "@nawah/contracts"
import { computerPowers, groupPowers, templatePowers } from "./botPowers.ts"
import { askFor, companyWords, consentOf, groupAsk, withConsents } from "./consent.ts"
import { consentAr, consentEn } from "./consentWords.ts"
import { FakeDb, FakeError } from "./fake/db.ts"
import { HTML_CSP } from "./html.ts"
import { buildPage, pagePartsMissing } from "./pageImages.ts"
import { emptyStore, type Store } from "./store.ts"

const REVIEWER = "b_reviewer"
/** Ali as the app has them: the Rooms and Bot Chat with Hussein's reviewer, which sends text to OpenAI. */
const world = () => {
  const db = new FakeDb()
  const chat = db.openBotChat(REVIEWER)
  const bot = db.bots.get(REVIEWER)!
  const room = [...db.rooms.values()].find((r) => db.participants.get(r.conversationId)?.has(REVIEWER))!
  const store = (): Store =>
    withConsents(
      {
        ...emptyStore,
        me: { person: db.people.get(db.meId)!, status: db.status.get(db.meId)! },
        conversations: Object.fromEntries(
          [chat.id, room.conversationId].map((id) => [id, db.conversationInfo(id)]),
        ) as never,
      },
      db.consents.list(),
    )
  const send = (conversationId: string, body: string): Message =>
    db.send({ conversationId, body, clientId: `c${Math.random()}`, threadRootId: null, alsoSentToRoom: false })
  return { db, bot, chat, room, store, send, group: room.groupId as string }
}
const code = (f: () => unknown) => {
  try {
    f()
    return null
  } catch (e) {
    return (e as FakeError).code
  }
}

describe("consent, in the app and the fake server", () => {
  it("a Bot Chat asks before the first message, and again for another company", () => {
    const w = world()
    const ask = askFor(w.store(), w.chat.id, ["hi"])!
    assert.deepStrictEqual(
      [ask.target, ask.companies, ask.changed],
      [{ _tag: "bot", botId: w.bot.id }, ["openai"], false],
    )
    assert.strictEqual(
      code(() => w.send(w.chat.id, "hi")),
      "bot-consent",
    )
    w.db.consents.set(ask.target, ask.companies, true)
    assert.isNull(askFor(w.store(), w.chat.id, ["hi"]))
    assert.strictEqual(w.send(w.chat.id, "hi").body, "hi")
    w.db.saveBot({ ...w.db.bots.get(REVIEWER)!, model: { instanceId: "claudeAgent", model: "x" } })
    const again = askFor(w.store(), w.chat.id, ["hi"])!
    assert.deepStrictEqual([again.companies, again.changed], [["anthropic"], true])
    assert.strictEqual(
      code(() => w.send(w.chat.id, "hi")),
      "bot-consent",
    )
  })

  it("a Room asks once for the Group; Not now is an answer, and a mention asks again", () => {
    const w = world()
    const strip = groupAsk(w.store(), w.room.conversationId)!
    assert.deepStrictEqual(strip.target, { _tag: "group", groupId: w.group } as never)
    // My own Bot isn't in the question.
    assert.notInclude(
      strip.bots.map((b) => b.ownerId as string),
      w.db.meId,
    )
    assert.isNull(askFor(w.store(), w.room.conversationId, ["hello everyone"]))
    w.db.consents.set(strip.target, strip.companies, false)
    assert.isNull(groupAsk(w.store(), w.room.conversationId))
    assert.isFalse(consentOf(w.store(), strip.target, "openai"))
    assert.isNotNull(askFor(w.store(), w.room.conversationId, [`@${w.bot.handle} hi`]))
    assert.strictEqual(
      code(() => w.send(w.room.conversationId, `@${w.bot.handle} hi`)),
      "bot-consent",
    )
    assert.isNull(code(() => w.send(w.room.conversationId, "hello everyone")))
  })

  it("my own Bot and an older server ask nothing", () => {
    const w = world()
    assert.isNull(askFor({ ...w.store(), consents: null }, w.chat.id, ["hi"]))
    const mine = { ...w.store(), me: { person: { id: w.bot.ownerId } } } as never as Store
    assert.isNull(askFor(mine, w.chat.id, ["hi"]))
  })

  it("an answer for a company that is gone is refused, and can be taken back", () => {
    const w = world()
    const target = { _tag: "bot", botId: w.bot.id } as const
    assert.strictEqual(
      code(() => w.db.consents.set(target, ["anthropic"], true)),
      "bot-consent-changed",
    )
    w.db.consents.set(target, ["openai"], true)
    w.db.saveBot({ ...w.db.bots.get(REVIEWER)!, model: null })
    assert.isFalse(w.db.consents.set(target, ["openai"], false)[0]!.allowed)
  })
})

describe("words", () => {
  it("English and Arabic match", () => assert.deepStrictEqual(parityIssues(consentEn, consentAr), []))
  it("a company nobody can name is its owner's choice", () => {
    const none = { key: "owner:p_1", name: null }
    assert.include(companyWords(none, "Hussein"), "Hussein")
    assert.strictEqual(companyWords(none, "Hussein", true), consentEn["ai.chosenByMe"])
    setLocale("ar")
    assert.include(companyWords(none, "Hussein"), "شركة ذكاء اصطناعي")
    setLocale("en")
  })
})

describe("what a Bot gets", () => {
  const texts = (list: ReadonlyArray<{ readonly text: string }>) => list.map((p) => p.text)
  it("on the computer: folder, mode, company, and that a template asks for nothing", () => {
    const none = { skills: [], connect: [], automations: [] }
    const out = computerPowers({
      mode: "full-access",
      project: null,
      company: { key: "openai", name: "OpenAI" },
      brings: none,
    })
    assert.deepStrictEqual(texts(out).slice(0, 2), [consentEn["gets.folder.own"], consentEn["gets.mode.full-access"]])
    assert.isTrue(out[1]!.strong)
    assert.include(texts(out)[2]!, "OpenAI")
    assert.strictEqual(texts(out)[3], consentEn["gets.nothing"])
  })
  it("from a template: skills by name, connections and paused tasks", () => {
    const out = texts(
      templatePowers({
        skills: [{ name: "deploy" }, { name: "review" }],
        connect: [{ name: "GitHub", why: "" }],
        automations: [{}],
      } as never),
    )
    assert.lengthOf(out, 3)
    assert.include(out[0]!, "deploy")
    assert.include(out[1]!, "GitHub")
    assert.include(out[2]!, "paused")
  })
  it("in a Group: what members may do, and more when @everyone may manage", () => {
    const usual = texts(groupPowers({ everyone: null, useAccess: "members", others: "approval-required" }))
    assert.include(usual, consentEn["gets.g.write"])
    assert.include(usual.join(), "Invite people")
    const strong = groupPowers({ everyone: ["ViewRoom", "ManageMessages"], useAccess: "owner", others: "auto" })
    assert.include(texts(strong), consentEn["gets.g.quiet"])
    assert.isTrue(strong.find((p) => p.icon === "shield")!.strong)
    // Nobody else asks it: nothing about others.
    assert.notInclude(texts(strong).join(), "others ask")
    assert.include(
      texts(groupPowers({ everyone: ["ViewRoom"], useAccess: "members", others: "auto" })),
      consentEn["gets.g.manageNone"],
    )
  })
})

describe("pages load nothing from other sites", () => {
  const CHART = "https://unpkg.com/chart.js@4.4.1/chart.js"
  const page = (over: object) =>
    ({
      id: `m_${Math.random()}`,
      body: `<script defer src="${CHART}"></script>`,
      pageImages: [],
      ...over,
    }) as never as Pick<Message, "id" | "body" | "pageImages">
  it("the policy names no host", () => {
    assert.notMatch(HTML_CSP, /https?:|\*|cdn|\.com/)
    assert.include(HTML_CSP, "connect-src 'none'")
  })
  it("a library file goes in with the type the server kept, in its place", async () => {
    const before = globalThis.fetch
    globalThis.fetch = (() =>
      Promise.resolve(new Response("let x", { headers: { "content-type": "application/octet-stream" } }))) as never
    const m = page({ pageImages: [{ url: CHART, media: { id: "md_1", contentType: "text/javascript" } }] })
    const out = await buildPage(m, () => Promise.resolve("https://nawah.example/m"))
    globalThis.fetch = before
    assert.strictEqual(out, `<script defer src="data:text/javascript;charset=utf-8;base64,${btoa("let x")}"></script>`)
    assert.isFalse(pagePartsMissing(m))
  })
  it("an old page, or a file the server left out, says so; one still being fetched doesn't", () => {
    assert.isTrue(pagePartsMissing(page({})))
    assert.isFalse(pagePartsMissing(page({ pageImages: null })))
    assert.isFalse(pagePartsMissing(page({ body: "<p>hi</p>" })))
  })
})

import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { Bot } from "./bot.ts"
import { aiCompanyOf, isBotLink, needsProviderName } from "./consent.ts"
import { findPageFiles, findPageImages, isLibraryFile } from "./pageImages.ts"

const model = (instanceId: string, slug = "m") => ({ instanceId, model: slug })

describe("aiCompanyOf", () => {
  it("knows T3's own providers, whatever T3 calls them", () => {
    assert.deepStrictEqual(aiCompanyOf(model("claudeAgent"), "Claude", "p_a"), { key: "anthropic", name: "Anthropic" })
    assert.deepStrictEqual(aiCompanyOf(model("codex"), null, "p_a"), { key: "openai", name: "OpenAI" })
    assert.isFalse(needsProviderName(model("codex")))
  })
  it("OpenCode is the company its model names; without one, T3's name", () => {
    assert.strictEqual(aiCompanyOf(model("opencode", "google/gemini-3"), "OpenCode", "p_a").key, "google")
    assert.deepStrictEqual(aiCompanyOf(model("opencode", "zen"), "OpenCode", "p_a"), {
      key: "custom:opencode",
      name: "OpenCode",
    })
  })
  it("a custom provider has T3's name; until it is known, its id", () => {
    assert.isTrue(needsProviderName(model("work")))
    assert.deepStrictEqual(aiCompanyOf(model("work"), "Work Gateway", "p_a"), {
      key: "custom:work gateway",
      name: "Work Gateway",
    })
    assert.strictEqual(aiCompanyOf(model("work"), null, "p_a").name, "work")
    // Not a name of Object's.
    assert.strictEqual(aiCompanyOf(model("constructor"), null, "p_a").key, "custom:constructor")
  })
  it("no model: only the owner knows, and another owner's is another answer", () => {
    assert.deepStrictEqual(aiCompanyOf(null, null, "p_a"), { key: "owner:p_a", name: null })
    assert.isFalse(needsProviderName(null))
  })
})

describe("a Bot from an older server", () => {
  it("decodes without the consent keys, and asks nothing", () => {
    const old = {
      id: "b_1",
      ownerId: "p_1",
      handle: "atlas",
      displayName: "Atlas",
      connectorId: "k_1",
      t3ProjectId: "",
      t3ProjectName: "",
      replyIn: "mention",
      chatMode: "threads",
      runtimeMode: "auto",
      model: null,
      photoUpdatedAt: null,
      createdAt: 1,
    }
    const bot = Schema.decodeUnknownSync(Schema.toCodecJson(Bot))(old)
    assert.deepStrictEqual([bot.ownerName, bot.aiCompany, bot.privacyUrl, bot.websiteUrl], [
      "",
      null,
      null,
      null,
    ] as never)
  })
})

describe("isBotLink", () => {
  it("only whole https addresses, with no name in front of the site", () => {
    for (const good of ["https://a.example", "https://a.example/privacy?x=1#y"]) assert.isTrue(isBotLink(good), good)
    for (const bad of [
      "http://a.example",
      "javascript:alert(1)",
      "https://nawah.app@evil.example",
      "https://localhost",
      "https://a b.example",
      "a.example",
      `https://a.example/${"x".repeat(500)}`,
    ])
      assert.isFalse(isBotLink(bad), bad)
  })
})

describe("findPageFiles", () => {
  const CHART = "https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js"

  it("only exact versions of public packages", () => {
    for (const good of [
      CHART,
      "https://unpkg.com/@scope/pkg@1.2.3-beta.1/x.css",
      "https://unpkg.com/three@0.170.0",
      "https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js",
    ])
      assert.isTrue(isLibraryFile(good), good)
    for (const bad of [
      "https://cdn.jsdelivr.net/npm/chart.js",
      "https://cdn.jsdelivr.net/npm/chart.js@4",
      "https://cdn.jsdelivr.net/npm/chart.js@latest/x.js",
      "https://cdn.jsdelivr.net/gh/someone/repo@1.2.3/x.js",
      "https://cdn.jsdelivr.net/npm/a@1.2.3/../../evil.js",
      "https://unpkg.com/a@1.2.3/x.js?leak=1",
      "https://unpkg.com.evil.example/a@1.2.3/x.js",
      "https://evil.example/https://unpkg.com/a@1.2.3",
      "http://unpkg.com/a@1.2.3",
    ])
      assert.isFalse(isLibraryFile(bad), bad)
  })

  it("scripts and stylesheets in order, wherever rel stands; nothing in comments, text or other links", () => {
    const source =
      `<!-- <script src="${CHART}"></script> --><link href="//unpkg.com/a@1.0.0/a.css" rel="preload stylesheet">` +
      `<link rel="icon" href="https://unpkg.com/a@1.0.0/a.ico"><script defer src='${CHART}'></script>` +
      `<script>const s = '<script src="${CHART}">'</script><script src="https://other.example/x.js"></script><p>${CHART}</p>`
    assert.deepStrictEqual(
      findPageFiles(source).map((f) => [f.kind, f.url, f.allowed]),
      [
        ["style", "https://unpkg.com/a@1.0.0/a.css", true],
        ["script", CHART, true],
        ["script", "https://other.example/x.js", false],
      ],
    )
    for (const f of findPageFiles(source))
      assert.include(["//unpkg.com/a@1.0.0/a.css", CHART, "https://other.example/x.js"], source.slice(f.start, f.end))
  })

  it("leaves the images as they were", () => {
    const source = `<script src="${CHART}"></script><img src="https://a.example/a.png">`
    assert.deepStrictEqual(
      findPageImages(source).map((i) => i.url),
      ["https://a.example/a.png"],
    )
  })
})

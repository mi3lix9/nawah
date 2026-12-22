import { assert, describe, it } from "@effect/vitest"
import { OPEN_RULES, type ServerRules } from "@nawah/contracts"
import { roomConnections } from "./agents.ts"
import { feedTabShown } from "./channels.ts"
import { FakeDb } from "./fake/db.ts"
import { allowedModes, cappedMode, fileTooBig, modesCapped } from "./serverRules.ts"
import { emptyStore, type Store } from "./store.ts"
import { findStory, ownerRing, rowRings, storiesOn, viewerQueue } from "./stories.ts"

const T0 = 1_760_000_000_000
const under = (rules: Partial<ServerRules>, store: Store = emptyStore): Store => ({
  ...store,
  server: { ...store.server, rules: { ...OPEN_RULES, ...rules } },
})

describe("what the server's rules turn off", () => {
  it("stories: no row, rings, viewer or quote target", () => {
    const db = new FakeDb(() => T0)
    const on: Store = { ...emptyStore, stories: db.storyBook.feed() }
    const story = rowRings(on, T0)[0]!.stories[0]!
    assert.isTrue(storiesOn(on))
    assert.isNotNull(findStory(on, story.id))
    const off = under({ stories: false }, on)
    assert.isFalse(storiesOn(off))
    assert.deepStrictEqual(rowRings(off, T0), [])
    assert.deepStrictEqual(viewerQueue(off, T0), [])
    assert.isNull(ownerRing(off, "p_hussein", T0))
    assert.isNull(findStory(off, story.id))
  })
  it("the Feed tab, also when I chose to show it", () => {
    const shown: Store = { ...emptyStore, feedPrefs: { ...emptyStore.feedPrefs, tab: "shown" } }
    assert.isTrue(feedTabShown(shown))
    assert.isFalse(feedTabShown(under({ channels: false }, shown)))
  })
  it("Connections of a room", () => {
    const connection = { id: "k_1", roomId: "r_1", enabled: true } as never
    const store: Store = { ...emptyStore, connections: { g_1: [connection] } }
    assert.lengthOf(roomConnections(store, "r_1"), 1)
    assert.lengthOf(roomConnections(under({ connections: false }, store), "r_1"), 0)
  })
})

describe("permission modes", () => {
  it("offers every mode up to the owner's highest", () => {
    assert.lengthOf(allowedModes(emptyStore), 4)
    assert.isFalse(modesCapped(emptyStore))
    const auto = under({ botMaxAccess: "auto" })
    assert.deepStrictEqual(allowedModes(auto), ["approval-required", "auto-accept-edits", "auto"])
    assert.strictEqual(cappedMode(auto, "full-access"), "auto")
    assert.strictEqual(cappedMode(auto, "approval-required"), "approval-required")
  })
})

describe("file size", () => {
  it("refuses only above the limit, and says it", () => {
    const rules = { ...OPEN_RULES, maxFileMb: 25 }
    assert.isNull(fileTooBig(rules, 25 * 1024 * 1024))
    assert.include(fileTooBig(rules, 25 * 1024 * 1024 + 1), "25 MB")
  })
})

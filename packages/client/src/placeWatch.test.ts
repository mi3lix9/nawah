import { assert, describe, it } from "@effect/vitest"
import { decide, distanceM, parseInside, parsePins, placeChange } from "./placeWatch.ts"

// Office at Al Olaya, Riyadh. 0.001° of latitude ≈ 111 m.
const office = { latitude: 24.7, longitude: 46.68, radius: 200 }
const pins = { pl_o: office }
const at = (dLatM: number, accuracy = 20, timestamp = 1_000) => ({
  latitude: office.latitude + dLatM / 111_195,
  longitude: office.longitude,
  accuracy,
  timestamp,
})

describe("place watch", () => {
  it("measures meters", () => {
    assert.approximately(distanceM(office, at(150)), 150, 1)
  })
  it("arrives within the radius and leaves only past radius + 50 m", () => {
    const a = decide({}, at(150), pins, ["pl_o"])
    assert.deepStrictEqual(a.events, [{ placeId: "pl_o", kind: "arrived", at: 1_000 }])
    // 230 m: in the margin, still inside.
    const b = decide(a.state, at(230, 20, 2_000), pins, ["pl_o"])
    assert.deepStrictEqual([b.events, b.state], [[], { pl_o: true }])
    const c = decide(b.state, at(260, 20, 3_000), pins, ["pl_o"])
    assert.deepStrictEqual(c.events, [{ placeId: "pl_o", kind: "left", at: 3_000 }])
  })
  it("ignores inaccurate fixes, unpinned and unwatched places", () => {
    assert.deepStrictEqual(decide({}, at(0, 400), pins, ["pl_o"]).events, [])
    assert.deepStrictEqual(decide({}, at(0), pins, ["pl_x"]).events, [])
    assert.deepStrictEqual(decide({}, at(0), pins, []).events, [])
  })
  it("a first fix outside records the state without sending left", () => {
    const r = decide({}, at(1_000), pins, ["pl_o"])
    assert.deepStrictEqual([r.events, r.state], [[], { pl_o: false }])
    assert.isNull(placeChange({ pl_o: true }, "pl_o", true, 5).event)
    assert.strictEqual(placeChange({ pl_o: true }, "pl_o", false, 5).event?.kind, "left")
  })
  it("parses stored pins and states, dropping junk", () => {
    assert.deepStrictEqual(parsePins('{"a":{"latitude":1,"longitude":2,"radius":100},"b":{"latitude":"x"}}'), {
      a: { latitude: 1, longitude: 2, radius: 100 },
    })
    assert.deepStrictEqual(parsePins("nope"), {})
    assert.deepStrictEqual(parseInside('{"a":true,"b":3}'), { a: true })
  })
})

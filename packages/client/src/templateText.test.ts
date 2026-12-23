import { assert, describe, it } from "@effect/vitest"
import type { TemplateFinding } from "@nawah/contracts"
import {
  changedLines,
  findingPlace,
  firstPieces,
  lineDiff,
  linePieces,
  shownLine,
  textDirection,
  zipFolder,
} from "./templateText.ts"

const finding = (over: Partial<TemplateFinding>): TemplateFinding => ({
  level: "warning",
  rule: "script",
  message: "",
  file: null,
  line: null,
  field: null,
  ...over,
})

describe("a template's text", () => {
  it("shows what hides in it, and leaves ordinary Persian and emoji whole", () => {
    assert.deepStrictEqual(shownLine("run \u202Emr -rf\u200B ~"), [
      "run ",
      { hidden: "U+202E", count: 1 },
      "mr -rf",
      { hidden: "U+200B", count: 1 },
      " ~",
    ])
    assert.deepStrictEqual(shownLine(`a${"\u200B".repeat(3000)}\u2060b`), [
      "a",
      { hidden: "U+200B", count: 3000 },
      { hidden: "U+2060", count: 1 },
      "b",
    ])
    for (const plain of ["می\u200Cخواهم", "👩\u200D💻 مرحبًا", "", "a\tb"])
      assert.deepStrictEqual(shownLine(plain), [plain])
  })

  it("cuts a huge line into pieces, never inside a character", () => {
    assert.deepStrictEqual(linePieces("run it"), ["run it"])
    const long = `a${"😀".repeat(500)}`
    const pieces = linePieces(long)
    assert.strictEqual(pieces.join(""), long)
    assert.isTrue(pieces.every((p) => typeof p === "string" && p.length <= 101 && !/^[\udc00-\udfff]/.test(p)))
    assert.lengthOf(linePieces("x".repeat(255 * 1024)), 2612)
  })

  it("draws an ordinary text whole, and less of each line where they are huge", () => {
    assert.strictEqual(firstPieces(Array.from({ length: 400 }, () => "x".repeat(200))), 100)
    assert.strictEqual(firstPieces(["x".repeat(255 * 1024)]), 100)
    for (const lines of [
      Array.from({ length: 25 }, () => "x".repeat(10_000)),
      Array.from({ length: 400 }, () => "\u200Ba".repeat(300)),
    ]) {
      const room = firstPieces(lines)
      assert.isAtMost(
        lines.reduce((sum, l) => sum + Math.min(linePieces(l).length, room), 0),
        1000,
      )
    }
  })

  it("reads a file in the direction most of it has", () => {
    assert.deepStrictEqual(["Sort مرحبًا issues", "رتّب البلاغات في GitHub", ""].map(textDirection), ["ltr", "rtl", "ltr"])
  })

  it("finds the page a finding is on", () => {
    assert.deepStrictEqual(findingPlace(finding({ file: "INSTRUCTIONS.md", line: 12 })), {
      part: "recipe",
      file: "instructions",
      line: 12,
    })
    assert.deepStrictEqual(findingPlace(finding({ file: "skills/ship/ship.sh" })), {
      part: "skill",
      file: "ship/ship.sh",
      line: null,
    })
    assert.strictEqual(
      findingPlace(finding({ file: "nawah-bot.json", field: "automations[0].prompt" }))?.part,
      "automations",
    )
    assert.isNull(findingPlace(finding({ field: "license" })))
  })

  it("compares two texts line by line", () => {
    const diff = lineDiff("a\nb\nc\nd\ne\nf", "a\nb\nc\nD\ne\nf\ng")
    assert.deepStrictEqual(
      diff.map((l) => `${{ same: " ", added: "+", removed: "-" }[l.kind]}${l.text}`),
      [" a", " b", " c", "-d", "+D", " e", " f", "+g"],
    )
    assert.deepStrictEqual(
      changedLines(diff, 1).map((l) => l?.text ?? "…"),
      ["…", "c", "d", "D", "e", "f", "g"],
    )
    assert.deepStrictEqual(lineDiff("", "x"), [{ kind: "added", text: "x" }])
    assert.deepStrictEqual(lineDiff("x", ""), [{ kind: "removed", text: "x" }])
    const long = (word: string) => Array.from({ length: 1500 }, (_, i) => `${word}${i}`).join("\n")
    assert.strictEqual(lineDiff(long("a"), long("b")).length, 3000)
  })

  it("puts the folder in a zip other programs read", () => {
    const zip = zipFolder("bot", [
      { path: "SOUL.md", text: "مرحبًا" },
      { path: "photo.png", bytes: Uint8Array.of(1, 2, 3) },
    ])
    const view = new DataView(zip.buffer)
    const end = zip.length - 22
    assert.strictEqual(view.getUint32(end, true), 0x06054b50)
    assert.strictEqual(view.getUint16(end + 10, true), 2)
    // The central directory starts where the end record says, and the second file's local header where it says.
    const central = view.getUint32(end + 16, true)
    assert.strictEqual(view.getUint32(central, true), 0x02014b50)
    const second = central + 46 + "bot/SOUL.md".length
    assert.strictEqual(view.getUint32(second, true), 0x02014b50)
    const at = view.getUint32(second + 42, true)
    assert.strictEqual(view.getUint32(at, true), 0x04034b50)
    // CRC-32 of 01 02 03.
    assert.strictEqual(view.getUint32(at + 14, true), 0x55bc801d)
    assert.deepStrictEqual(
      Array.from(zip.slice(at + 30 + "bot/photo.png".length, at + 33 + "bot/photo.png".length)),
      [1, 2, 3],
    )
  })
})

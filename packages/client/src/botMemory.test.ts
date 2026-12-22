import { assert, describe, it } from "@effect/vitest"
import { applyMemoryChange, type MemoryItem, memoryItems, parseMemory } from "./botMemory.ts"

const texts = (md: string) => memoryItems(md).map((i) => i.text)
const item = (md: string, text: string): MemoryItem => memoryItems(md).find((i) => i.text === text)!
const edit = (md: string, was: string, text: string) => applyMemoryChange(md, { ...item(md, was), _tag: "edit", text })
const del = (md: string, was: string) => applyMemoryChange(md, { ...item(md, was), _tag: "delete" })
const add = (md: string, text: string) => applyMemoryChange(md, { _tag: "add", text })

const RICH = [
  "---",
  "# What I keep in mind  ",
  "",
  "Likes short answers.",
  "- Bullets first.",
  "* Star item  ",
  "1. First",
  "2) Second",
  "- [x] Done task",
  "- Parent",
  "  - child one",
  "\t- child two",
  "",
  "",
  "## Code ##",
  "```ts",
  "- not an item",
  "# not a heading",
  "```",
  "Title",
  "=====",
  "| a | b |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  "> quoted",
  "<!-- hidden",
  "- still hidden",
  "-->",
  "    indented code",
  "",
  "- Last",
].join("\n")

describe("parseMemory", () => {
  it("reads list items and plain lines, and nothing else, as items", () => {
    assert.deepStrictEqual(texts(RICH), [
      "Likes short answers.",
      "Bullets first.",
      "Star item",
      "First",
      "Second",
      "Done task",
      "Last",
    ])
  })
  it("shows headings, and keeps a nested list and a code block whole", () => {
    const blocks = parseMemory(RICH)
    assert.deepStrictEqual(
      blocks.flatMap((b) => (b._tag === "heading" ? [b.text] : [])),
      ["What I keep in mind", "Code"],
    )
    const raw = blocks.flatMap((b) => (b._tag === "raw" ? [b.text] : []))
    assert.include(raw, "- Parent\n  - child one\n\t- child two")
    assert.isTrue(raw.some((r) => r.startsWith("```ts\n- not an item\n# not a heading\n```")))
  })
  it("an item with a paragraph under it is not a simple item", () =>
    assert.deepStrictEqual(texts("- a\n\n  more about a\n- b\n"), ["b"]))
  it("a table without outer pipes stays whole", () =>
    assert.deepStrictEqual(texts("a | b\n--- | ---\n1 | 2\n\n- x"), ["x"]))
  it("tells identical lines apart", () =>
    assert.deepStrictEqual(
      memoryItems("- a\n- a\n").map((i) => i.nth),
      [0, 1],
    ))
  it("empty text has no blocks", () => assert.deepStrictEqual(parseMemory("\n \n"), []))
})

describe("applyMemoryChange", () => {
  it("editing any item changes only its words", () => {
    for (const i of memoryItems(RICH)) {
      const next = applyMemoryChange(RICH, { ...i, _tag: "edit", text: "NEW" })!
      assert.strictEqual(next, RICH.slice(0, i.from) + "NEW" + RICH.slice(i.to))
    }
  })
  it("deleting any item removes only its line", () => {
    for (const i of memoryItems(RICH)) {
      const next = applyMemoryChange(RICH, { ...i, _tag: "delete" })!
      assert.strictEqual(next, RICH.slice(0, i.start) + RICH.slice(i.end))
    }
  })
  it("keeps CRLF line endings", () => {
    const md = "# T\r\n\r\n- a\r\n- b\r\n"
    assert.strictEqual(edit(md, "a", "c"), "# T\r\n\r\n- c\r\n- b\r\n")
    assert.strictEqual(add(md, "d"), "# T\r\n\r\n- a\r\n- b\r\n- d\r\n")
  })
  it("adds after the last item, with its mark", () => {
    assert.strictEqual(add("", "a"), "- a\n")
    assert.strictEqual(add("# T\n\n- a\n", "b"), "# T\n\n- a\n- b\n")
    assert.strictEqual(add("* a", "b"), "* a\n* b\n")
    assert.strictEqual(add("1. a\n2. b\n\n", "c"), "1. a\n2. b\n3. c\n\n")
    assert.strictEqual(add("- [x] a\n", "b"), "- [x] a\n- b\n")
  })
  it("adds apart from a heading, a nested list or code", () => {
    assert.strictEqual(add("# T\n", "a"), "# T\n\n- a\n")
    assert.strictEqual(add("```\nx\n```", "a"), "```\nx\n```\n\n- a\n")
    assert.deepStrictEqual(texts(add("- p\n  - c\n", "a")!), ["a"])
  })
  it("an addition never lands inside code nobody closed", () => {
    const next = add("- a\n```\ncode\n", "b")!
    assert.deepStrictEqual(texts(next), ["b", "a"])
    assert.isTrue(next.endsWith("- a\n```\ncode\n"))
  })
  it("line breaks in an item become spaces", () => assert.strictEqual(edit("- a\n", "a", " x\n\n y "), "- x y\n"))
  it("a plain line can't turn into code or a heading and swallow the rest", () => {
    assert.strictEqual(edit("a\n- b\n", "a", "``` x"), "- ``` x\n- b\n")
    assert.strictEqual(edit("a\n- b\n", "a", "# x"), "- # x\n- b\n")
  })
  it("never writes a second list mark", () => {
    assert.strictEqual(edit("- milk\n", "milk", "[ ] milk"), "- [ ] milk\n")
    assert.strictEqual(edit("milk\n", "milk", "- milk"), "milk\n")
    assert.strictEqual(edit("- milk\n", "milk", "- tea"), "- tea\n")
    assert.strictEqual(edit("- a\n- b\n", "a", "---"), "- ---\n- b\n")
    assert.strictEqual(add("- a\n", "- b"), "- a\n- b\n")
  })
  it("empty words change nothing", () => {
    assert.isNull(edit("- a\n", "a", "  "))
    assert.isNull(add("- a\n", "\n"))
  })
  it("re-applies to a newer text the Bot wrote", () => {
    const a = item("- a\n- b\n", "a")
    assert.strictEqual(
      applyMemoryChange("# New\n\n- b\n- a\n- c\n", { ...a, _tag: "edit", text: "A" }),
      "# New\n\n- b\n- A\n- c\n",
    )
  })
  it("says so when the item is gone from the newer text", () => {
    const a = item("- a\n- b\n", "a")
    assert.isNull(applyMemoryChange("- a, reworded\n- b\n", { ...a, _tag: "edit", text: "A" }))
    assert.isNull(applyMemoryChange("- b\n", { ...a, _tag: "delete" }))
  })
  it("with one duplicate gone, the one left is the item", () => assert.strictEqual(del("- a\n- b\n", "a"), "- b\n"))
  it("deletes the right one of two identical lines", () => {
    const second = memoryItems("- a\n\n- a\n")[1]!
    assert.strictEqual(applyMemoryChange("- a\n\n- a\n", { ...second, _tag: "delete" }), "- a\n\n")
  })
})

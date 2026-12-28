import { describe, expect, it } from "vitest"
import { MAX_BODY } from "@nawah/contracts"
import {
  applyFormat,
  growingMarkdown,
  highlightMarkdown,
  parseMarkdown,
  type Block,
  type Format,
  type Inline,
  type MarkSpan,
} from "./markdown.ts"

const t = (text: string): Inline => ({ type: "text", text })
const para = (...children: Inline[]): Block => ({ type: "paragraph", children })

describe("parseMarkdown", () => {
  it("handles empty and whitespace input", () => {
    expect(parseMarkdown("")).toEqual([])
    expect(parseMarkdown("  \n\n")).toEqual([])
  })

  it("parses inline formats and nesting", () => {
    expect(parseMarkdown("**a** _b_ ~~c~~ `d`")).toEqual([
      para(
        { type: "strong", children: [t("a")] },
        t(" "),
        { type: "em", children: [t("b")] },
        t(" "),
        { type: "del", children: [t("c")] },
        t(" "),
        { type: "code", text: "d" },
      ),
    ])
    expect(parseMarkdown("**a _b_**")).toEqual([
      para({ type: "strong", children: [t("a "), { type: "em", children: [t("b")] }] }),
    ])
  })

  it("keeps soft line breaks as br", () => {
    expect(parseMarkdown("one\ntwo")).toEqual([para(t("one"), { type: "br" }, t("two"))])
  })

  it("normalizes CRLF", () => {
    expect(parseMarkdown("one\r\ntwo\r\n\r\nthree")).toEqual([
      para(t("one"), { type: "br" }, t("two")),
      para(t("three")),
    ])
  })

  it("parses headings, hr, quotes and fenced code", () => {
    const out = parseMarkdown("## Title\n\n---\n\n> quoted\n\n```ts\nconst a = 1\n```")
    expect(out).toEqual([
      { type: "heading", level: 2, children: [t("Title")] },
      { type: "hr" },
      { type: "quote", children: [para(t("quoted"))] },
      { type: "code", lang: "ts", text: "const a = 1" },
    ])
    expect(parseMarkdown("```\nx\n```")).toEqual([{ type: "code", lang: null, text: "x" }])
  })

  it("parses lists, ordered start and task items", () => {
    expect(parseMarkdown("- a\n- b")).toEqual([
      {
        type: "list",
        ordered: false,
        start: 1,
        items: [
          { checked: null, children: [para(t("a"))] },
          { checked: null, children: [para(t("b"))] },
        ],
      },
    ])
    // One numbered line is a sentence ("2026. What a year"), not a list: it stays as it was typed.
    expect(parseMarkdown("2026. What a *year*")).toEqual([
      {
        type: "paragraph",
        children: [
          { type: "text", text: "2026. What a " },
          { type: "em", children: [{ type: "text", text: "year" }] },
        ],
      },
    ])
    expect(parseMarkdown("5) Ok")).toEqual([{ type: "paragraph", children: [{ type: "text", text: "5) Ok" }] }])
    expect(parseMarkdown("1. a\n   - b")).toMatchObject([
      { type: "paragraph", children: [{ type: "text", text: "1. a" }] },
      { type: "list", ordered: false },
    ])
    const ordered = parseMarkdown("3. a\n4. b")[0]
    expect(ordered).toMatchObject({ type: "list", ordered: true, start: 3 })
    const tasks = parseMarkdown("- [x] done\n- [ ] todo")[0] as Extract<Block, { type: "list" }>
    expect(tasks.items.map((i) => i.checked)).toEqual([true, false])
    expect(tasks.items[0]!.children).toEqual([para(t("done"))])
  })

  it("parses nested lists", () => {
    const list = parseMarkdown("- a\n  - b")[0] as Extract<Block, { type: "list" }>
    expect(list.items[0]!.children.map((c) => c.type)).toEqual(["paragraph", "list"])
  })

  it("parses tables with alignment", () => {
    expect(parseMarkdown("| a | b | c |\n|:--|:-:|--:|\n| 1 | **2** | 3 |")).toEqual([
      {
        type: "table",
        align: ["left", "center", "right"],
        header: [[t("a")], [t("b")], [t("c")]],
        rows: [[[t("1")], [{ type: "strong", children: [t("2")] }], [t("3")]]],
      },
    ])
  })

  it("keeps raw HTML as text", () => {
    const flat = JSON.stringify(parseMarkdown("<script>alert(1)</script>\n\nhi <b>x</b> <img src=x onerror=1>"))
    expect(flat).toContain("<script>alert(1)</script>")
    expect(flat).not.toMatch(/"type":"(html|script|img)"/)
    expect(parseMarkdown("<script>alert(1)</script>")).toEqual([para(t("<script>alert(1)</script>"))])
  })

  it("links only http, https and mailto", () => {
    expect(parseMarkdown("[a](https://x.dev/p)")).toEqual([
      para({ type: "link", href: "https://x.dev/p", children: [t("a")] }),
    ])
    expect(parseMarkdown("[a](mailto:me@x.dev)")[0]).toMatchObject({ children: [{ type: "link" }] })
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "vbscript:x"]) {
      const out = JSON.stringify(parseMarkdown(`[click](${bad})`))
      expect(out).not.toContain('"link"')
      expect(out).toContain("click")
    }
  })

  it("autolinks bare urls", () => {
    expect(parseMarkdown("see https://x.dev now")).toEqual([
      para(t("see "), { type: "link", href: "https://x.dev", children: [t("https://x.dev")] }, t(" now")),
    ])
  })

  it("autolinks bare urls without trailing punctuation, not in code, next to mentions and hashtags", () => {
    const link = (href: string): Inline => ({ type: "link", href, children: [t(href)] })
    expect(parseMarkdown("see https://x.dev/a_b_c, ok.")).toEqual([
      para(t("see "), link("https://x.dev/a_b_c"), t(", ok.")),
    ])
    expect(parseMarkdown("(https://x.dev/a)")).toEqual([para(t("("), link("https://x.dev/a"), t(")"))])
    expect(parseMarkdown("`https://x.dev` https://y.dev!")).toEqual([
      para({ type: "code", text: "https://x.dev" }, t(" "), link("https://y.dev"), t("!")),
    ])
    expect(parseMarkdown("@bob_1 https://x.dev/#top #tag")).toEqual([
      para({ type: "mention", handle: "bob_1" }, t(" "), link("https://x.dev/#top"), t(" "), {
        type: "hashtag",
        tag: "tag",
      }),
    ])
    expect(parseMarkdown("[docs](https://x.dev/p) and **https://y.dev**")).toEqual([
      para({ type: "link", href: "https://x.dev/p", children: [t("docs")] }, t(" and "), {
        type: "strong",
        children: [link("https://y.dev")],
      }),
    ])
  })

  it("mentions are case-insensitive", () => {
    expect(parseMarkdown("hi @Bob_1")).toEqual([para(t("hi "), { type: "mention", handle: "bob_1" })])
  })

  it("finds mentions in text but not in code", () => {
    expect(parseMarkdown("hi @bob_1, **@alice**!")).toEqual([
      para(
        t("hi "),
        { type: "mention", handle: "bob_1" },
        t(", "),
        {
          type: "strong",
          children: [{ type: "mention", handle: "alice" }],
        },
        t("!"),
      ),
    ])
    expect(JSON.stringify(parseMarkdown("`@bob_1`\n\n```\n@bob_1\n```"))).not.toContain("mention")
    expect(JSON.stringify(parseMarkdown("mail me@bob_1.dev"))).not.toContain("mention")
  })

  it("finds Telegram hashtags outside code, not numbers, link fragments or headings", () => {
    expect(parseMarkdown("ship #launch_v2 (#Q4), @bob_1 #2 a.com/#x")).toEqual([
      para(
        t("ship "),
        { type: "hashtag", tag: "launch_v2" },
        t(" ("),
        { type: "hashtag", tag: "Q4" },
        t("), "),
        { type: "mention", handle: "bob_1" },
        t(" #2 a.com/#x"),
      ),
    ])
    expect(parseMarkdown("#tag first")).toEqual([para({ type: "hashtag", tag: "tag" }, t(" first"))])
    expect(parseMarkdown("# Title")[0]!.type).toBe("heading")
    expect(JSON.stringify(parseMarkdown("`#tag`"))).not.toContain("hashtag")
  })

  it("renders escapes and images as text", () => {
    expect(parseMarkdown("\\*a\\*").map(merge)).toEqual([para(t("*a*"))])
    expect(JSON.stringify(parseMarkdown("![alt](https://x.dev/a.png)"))).toContain("alt")
  })

  it("never throws on junk", () => {
    expect(() => parseMarkdown("[[[ ](((\n```\n**_~~" + "\u0000".repeat(50))).not.toThrow()
  })
})

/** Merge adjacent text inlines so escape-splitting doesn't matter to the comparison. */
const merge = (b: Block): Block =>
  b.type === "paragraph"
    ? para(
        ...b.children.reduce<Inline[]>((acc, i) => {
          const last = acc[acc.length - 1]
          if (last?.type === "text" && i.type === "text") acc[acc.length - 1] = t(last.text + i.text)
          else acc.push(i)
          return acc
        }, []),
      )
    : b

const slices = (text: string, kind: MarkSpan["kind"]) =>
  highlightMarkdown(text)
    .filter((s) => s.kind === kind)
    .map((s) => text.slice(s.from, s.to))

describe("highlightMarkdown", () => {
  it("styles inline formats and dims their markers", () => {
    expect(slices("a **b** c", "strong")).toEqual(["**b**"])
    expect(slices("a **b** c", "marker")).toEqual(["**", "**"])
    expect(slices("a _b_ c", "em")).toEqual(["_b_"])
    expect(slices("a *b* c", "em")).toEqual(["*b*"])
    expect(slices("a ~~b~~ c", "del")).toEqual(["~~b~~"])
    expect(slices("a `b` c", "code")).toEqual(["`b`"])
    expect(slices("see @bob_1 ok", "mention")).toEqual(["@bob_1"])
    expect(slices("#tag and (#مرحبا) #2 x#y", "hashtag")).toEqual(["#tag", "#مرحبا"])
    expect(slices("$review it for $5 ($deploy:prod)", "skill")).toEqual(["$review", "$deploy:prod"])
  })

  it("styles links with markers for the syntax", () => {
    expect(slices("x [a](https://x.dev) y", "link")).toEqual(["[a](https://x.dev)"])
    expect(slices("x [a](https://x.dev) y", "marker")).toEqual(["[", "](https://x.dev)"])
  })

  it("styles bare https links without trailing punctuation, not in code", () => {
    expect(slices("see https://x.dev/a. and (https://y.dev) `https://z.dev`", "link")).toEqual([
      "https://x.dev/a",
      "https://y.dev",
    ])
    expect(slices("xhttps://x.dev http://y.dev", "link")).toEqual([])
  })

  it("styles block prefixes", () => {
    expect(slices("# Title\nbody", "heading")).toEqual(["# Title"])
    expect(slices("# Title\nbody", "marker")).toEqual(["# "])
    expect(slices("> q", "quote")).toEqual(["> q"])
    expect(slices("> q", "marker")).toEqual(["> "])
    expect(slices("- a\n1. b", "list")).toEqual(["- a", "1. b"])
    expect(slices("- a\n1. b", "marker")).toEqual(["- ", "1. "])
  })

  it("styles fenced code blocks and ignores inline syntax inside", () => {
    const text = "x\n```js\n**no** @bob_1\n```\ny **yes**"
    expect(slices(text, "codeblock")).toEqual(["```js\n**no** @bob_1\n```"])
    expect(slices(text, "strong")).toEqual(["**yes**"])
    expect(slices(text, "mention")).toEqual([])
  })

  it("treats an unclosed fence as code to the end", () => {
    expect(slices("```\n**a**", "codeblock")).toEqual(["```\n**a**"])
  })

  it("styles inline syntax nested in blocks", () => {
    expect(slices("> **b**", "strong")).toEqual(["**b**"])
    expect(slices("**a _b_**", "em")).toEqual(["_b_"])
  })

  it("ignores half-typed syntax", () => {
    for (const half of ["**bol", "_it", "~~x", "`co", "[a](", "[a]", "a * b * c", "snake_case_word", "2 * 3 * 4"]) {
      const kinds = highlightMarkdown(half).map((s) => s.kind)
      expect(kinds, half).toEqual([])
    }
  })

  it("returns sorted, in-range spans", () => {
    const text = "# h **a _b_** `c` @bob_1\n> [l](https://x.dev)\n```\nz\n```"
    const spans = highlightMarkdown(text)
    for (const s of spans) {
      expect(s.from).toBeGreaterThanOrEqual(0)
      expect(s.to).toBeLessThanOrEqual(text.length)
      expect(s.from).toBeLessThan(s.to)
    }
    expect(spans.map((s) => s.from)).toEqual(spans.map((s) => s.from).sort((a, b) => a - b))
  })

  it("handles CRLF and empty input", () => {
    expect(highlightMarkdown("")).toEqual([])
    expect(slices("# a\r\n**b**", "strong")).toEqual(["**b**"])
  })

  it("stays fast on MAX_BODY input", () => {
    const realistic = "# Heading\n> quote **bold** _em_ `code` [l](https://x.dev) @bob_1\n- item ~~x~~\n".repeat(
      Math.ceil(MAX_BODY / 75),
    )
    const pathological = "*a ".repeat(MAX_BODY / 3)
    const unclosed = "**a _b `c [d ".repeat(MAX_BODY / 13)
    for (const input of [realistic.slice(0, MAX_BODY), pathological, unclosed]) {
      highlightMarkdown(input) // warm up
      const t0 = performance.now()
      highlightMarkdown(input)
      expect(performance.now() - t0).toBeLessThan(20)
    }
  })
})

const fmt = (marked: string, format: Format) => {
  // `|` marks the caret, `[…]` the selection.
  const open = marked.indexOf("[")
  const close = marked.indexOf("]")
  const caret = marked.indexOf("|")
  const text = marked.replace(/[[\]|]/g, "")
  const sel = open >= 0 ? { start: open, end: close - 1 } : { start: caret, end: caret }
  const out = applyFormat(text, sel, format)
  const { start, end } = out.sel
  return start === end
    ? out.text.slice(0, start) + "|" + out.text.slice(start)
    : out.text.slice(0, start) + "[" + out.text.slice(start, end) + "]" + out.text.slice(end)
}

describe("applyFormat", () => {
  it.each<[Format, string]>([
    ["bold", "**"],
    ["italic", "_"],
    ["strike", "~~"],
    ["code", "`"],
  ])("wraps and unwraps a selection for %s", (format, d) => {
    const wrapped = fmt("a [b] c", format)
    expect(wrapped).toBe(`a ${d}[b]${d} c`)
    expect(fmt(wrapped, format)).toBe("a [b] c")
  })

  it("unwraps when the selection includes the markers", () => {
    expect(fmt("a [**b**] c", "bold")).toBe("a [b] c")
  })

  it("inserts markers around the caret for an empty selection and toggles back", () => {
    expect(fmt("a |", "bold")).toBe("a **|**")
    expect(fmt("a **|**", "bold")).toBe("a |")
  })

  it("wraps links and selects the url", () => {
    const out = applyFormat("a b c", { start: 2, end: 3 }, "link")
    expect(out.text).toBe("a [b](url) c")
    expect(out.text.slice(out.sel.start, out.sel.end)).toBe("url")
  })

  it("prefixes and unprefixes each selected line", () => {
    // the selection keeps covering the same characters; the prefixes sit before it
    expect(fmt("[a\nb]", "bullet")).toBe("- [a\n- b]")
    expect(fmt("- [a\n- b]", "bullet")).toBe("[a\nb]")
    expect(fmt("[a\nb]", "numbered")).toBe("1. [a\n2. b]")
    expect(fmt("1. [a\n2. b]", "numbered")).toBe("[a\nb]")
    expect(fmt("[a\nb]", "quote")).toBe("> [a\n> b]")
    expect(fmt("> [a\nb]", "quote")).toBe("> [a\n> b]")
  })

  it("block formats skip blank lines and don't count them", () => {
    expect(fmt("[a\n\nb]", "bullet")).toBe("- [a\n\n- b]")
    expect(fmt("- [a\n\n- b]", "bullet")).toBe("[a\n\nb]")
    expect(fmt("[a\n\nb]", "numbered")).toBe("1. [a\n\n2. b]")
    expect(fmt("1. [a\n\n2. b]", "numbered")).toBe("[a\n\nb]")
    expect(fmt("[a\n\nb]", "quote")).toBe("> [a\n\n> b]")
    expect(fmt("> [a\n\n> b]", "quote")).toBe("[a\n\nb]")
  })

  it("an inline format doesn't eat a longer run of the same delimiter", () => {
    expect(fmt("__[x]__", "italic")).toBe("___[x]___")
    expect(fmt("[__x__]", "italic")).toBe("_[__x__]_")
    expect(fmt("``[x]``", "code")).toBe("```[x]```")
    // the bold of a bold-italic still comes off
    expect(fmt("***[x]***", "bold")).toBe("*[x]*")
  })

  it("applies a block format to the caret's line only", () => {
    expect(fmt("one\ntw|o\nthree", "bullet")).toBe("one\n- tw|o\nthree")
    expect(fmt("|", "quote")).toBe("> |")
  })

  it("wraps and unwraps code blocks on their own lines", () => {
    expect(fmt("a\n[b]\nc", "codeblock")).toBe("a\n```\n[b]\n```\nc")
    expect(fmt("a\n```\n[b]\n```\nc", "codeblock")).toBe("a\n[b]\nc")
    expect(fmt("x[b]", "codeblock")).toBe("x\n```\n[b]\n```")
    expect(fmt("|", "codeblock")).toBe("```\n|\n```")
  })

  it("round-trips every format on a selection and on a caret", () => {
    const formats: Format[] = ["bold", "italic", "strike", "code", "bullet", "numbered", "quote", "codeblock"]
    for (const f of formats) {
      // a code block starts and ends on its own lines, so mid-line input can't round-trip
      for (const input of f === "codeblock" ? ["x\n[y\nz]\nw", "ab\n|"] : ["a [b] c", "x\n[y\nz]\nw", "ab|c"]) {
        expect(fmt(fmt(input, f), f), `${f} ${JSON.stringify(input)}`).toBe(input)
      }
    }
  })

  it("handles CRLF-free multi-line and out-of-range selections without throwing", () => {
    expect(() => applyFormat("abc", { start: 5, end: 9 }, "bold")).not.toThrow()
    expect(() => applyFormat("", { start: 0, end: 0 }, "numbered")).not.toThrow()
  })
})

describe("growingMarkdown", () => {
  const LONG = [
    "# A title",
    "Some **bold** words\nand a second line with @everyone and #tag",
    "- one\n- two\n\n  still two\n- [ ] three",
    "1. first\n\n2. second",
    "```ts\nconst a = 1\n\n# not a title\n```",
    "> a quote\n> goes on",
    "| a | b |\n|---|---|\n| 1 | 2 |",
    "A title under a line\n---",
    "text\n#tag\n1) x\n***\nthe [end](https://example.com)",
  ].join("\n\n")

  it("gives what parseMarkdown gives, letter by letter", () => {
    const grow = growingMarkdown()
    for (let n = 0; n <= LONG.length; n++) {
      const body = LONG.slice(0, n)
      expect(grow(body, ["everyone"]), JSON.stringify(body.slice(-20))).toEqual(parseMarkdown(body, ["everyone"]))
    }
  })

  it("doesn't take the last block for done when only spaces follow it", () => {
    const body = "* b c\n\t1. # 2.2.    ==**~~~\n    |-|-|b c~~~\n=  \t"
    const grow = growingMarkdown()
    for (let n = 0; n <= body.length; n++) expect(grow(body.slice(0, n))).toEqual(parseMarkdown(body.slice(0, n)))
  })

  it("does so for any pieces, however they fit together", () => {
    const pieces = [
      "#",
      "# ",
      "- ",
      "1. ",
      "2.",
      "\n",
      "\n\n",
      "  ",
      "    ",
      "```",
      "~~~\n",
      "> ",
      "|a|b|\n",
      "|-|-|",
      "a",
      "b c",
      "**",
      "---",
      "=",
      "<b>",
      "`",
      "\t",
      "[x]",
      "* ",
    ]
    let seed = 7
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let i = 0; i < 300; i++) {
      const grow = growingMarkdown()
      let body = ""
      for (let k = 0; k < 30; k++) {
        body += pieces[next(pieces.length)]!
        // As text: comparing the trees this often takes seconds.
        const [now, whole] = [JSON.stringify(grow(body)), JSON.stringify(parseMarkdown(body))]
        if (now !== whole) expect(now, JSON.stringify(body)).toBe(whole)
      }
    }
  })

  it("keeps the blocks that are done, and reads again when the words are others", () => {
    const grow = growingMarkdown()
    const before = grow(LONG)
    const after = grow(`${LONG} and on`)
    expect(after.length).toBe(before.length)
    expect(after.filter((b, i) => b !== before[i]).length).toBe(1)
    expect(grow("Something else")).toEqual(parseMarkdown("Something else"))
    // An address given last reaches the words above it.
    expect(grow("[a]\n\nb\n\nc\n\nd\n\n[a]: https://example.com")).toEqual(
      parseMarkdown("[a]\n\nb\n\nc\n\nd\n\n[a]: https://example.com"),
    )
  })
})

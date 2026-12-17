import type { Block } from "@nawah/client"
import { describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { UiSchema } from "effect/ui"
import { Markdown, mentionedHandles } from "./markdown.ts"

const NoMessage = UiSchema.TaggedEnum({ Never: {} })
const Host = (blocks: ReadonlyArray<Block>, mentioned: ReadonlySet<string> = new Set()) =>
  Html.component({ name: "Host", props: Schema.Struct({}), model: Schema.Struct({}), message: NoMessage }).make({
    init: () => ({}),
    update: { Never: ($) => $.model },
    view: (h) => h.div.children(Markdown(h as never, blocks, mentioned) as never),
  })

const t = (text: string) => ({ type: "text", text }) as const

describe("Markdown renders a parsed body with elements, never HTML", () => {
  it.effect("inline marks, links, code and raw HTML as text", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        Host([
          {
            type: "paragraph",
            children: [
              { type: "strong", children: [t("bold")] },
              { type: "em", children: [t("it")] },
              { type: "del", children: [t("gone")] },
              { type: "code", text: "x()" },
              { type: "link", href: "https://nawah.dev", children: [t("site")] },
              t("<b>raw</b>"),
            ],
          },
        ]),
        {},
      )
      s.expect(Locator.text("bold", { exact: true })).toHaveAttribute("class", /font-semibold/)
      s.expect(Locator.text("gone", { exact: true })).toHaveAttribute("class", /line-through/)
      s.expect(Locator.text("x()", { exact: true })).toHaveAttribute("class", /font-mono/)
      s.expect(HtmlLocator.role("link", { name: "site" })).toHaveAttribute("href", "https://nawah.dev")
      s.expect(HtmlLocator.role("link", { name: "site" })).toHaveAttribute("rel", "noopener noreferrer")
      s.expect(Locator.tag("p")).toHaveText(/site<b>raw<\/b>$/)
    }),
  )

  it.effect("headings, quotes, code blocks, task lists and scrolling tables", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        Host([
          { type: "heading", level: 2, children: [t("Plan")] },
          { type: "quote", children: [{ type: "paragraph", children: [t("quoted")] }] },
          { type: "code", lang: "ts", text: "const a = 1" },
          {
            type: "list",
            ordered: false,
            start: 1,
            items: [
              { checked: true, children: [{ type: "paragraph", children: [t("done")] }] },
              { checked: false, children: [{ type: "paragraph", children: [t("todo")] }] },
            ],
          },
          { type: "list", ordered: true, start: 3, items: [{ checked: null, children: [] }] },
          {
            type: "table",
            align: ["left", "right"],
            header: [[t("Name")], [t("Qty")]],
            rows: [[[t("tea")], [t("2")]]],
          },
          { type: "hr" },
        ]),
        {},
      )
      s.expect(HtmlLocator.role("heading", { name: "Plan" })).toExist()
      s.expect(Locator.text("quoted")).toExist()
      s.expect(Locator.text("const a = 1", { exact: true })).toExist()
      s.expect(HtmlLocator.role("checkbox", { name: "done" })).toBeChecked()
      s.expect(HtmlLocator.role("checkbox", { name: "done" })).toBeDisabled()
      s.expect(HtmlLocator.role("checkbox", { name: "todo" })).toBeChecked(false)
      s.expect(Locator.and(Locator.tag("ol"), Locator.attr("start", "3"))).toExist()
      s.expect(HtmlLocator.role("table")).toExist()
      s.expect(HtmlLocator.role("columnheader", { name: "Qty" })).toHaveAttribute("class", /text-right/)
      s.expect(HtmlLocator.role("cell", { name: "tea" })).toExist()
      s.expect(HtmlLocator.role("separator")).toExist()
    }),
  )

  it.effect("only mentions the message resolved are highlighted", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        Host(
          [
            {
              type: "paragraph",
              children: [{ type: "mention", handle: "sara" }, t(" and "), { type: "mention", handle: "nobody" }],
            },
          ],
          new Set(["sara"]),
        ),
        {},
      )
      s.expect(Locator.text("@sara", { exact: true })).toHaveAttribute("class", /text-\[var\(--mention\)\]/)
      // An unresolved @handle is plain text, part of the paragraph's text.
      s.expect(Locator.and(Locator.tag("p"), Locator.text("@sara and @nobody", { exact: true }))).toExist()
      s.expect(Locator.and(Locator.tag("span"), Locator.text("@nobody", { exact: true }))).toHaveCount(0)
    }),
  )
})

describe("mentionedHandles", () => {
  it("reads each resolved span's handle from the body", ({ expect }) => {
    const handles = mentionedHandles("hi @sara and @nobody", [{ start: 3, end: 8 }])
    expect([...handles]).toEqual(["sara"])
  })
  it("is case-insensitive: @Sara is sara, as the parser says", ({ expect }) => {
    expect([...mentionedHandles("hi @Sara", [{ start: 3, end: 8 }])]).toEqual(["sara"])
  })
})

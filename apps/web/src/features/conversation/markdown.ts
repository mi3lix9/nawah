import type { Block, Inline } from "@nawah/client"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Message } from "../../app/messages.ts"

type H = Html.H<Message>

/** Handles the server resolved as mentions: `@handle` at each span of the body. */
export const mentionedHandles = (body: string, mentions: ReadonlyArray<{ start: number; end: number }>) =>
  new Set(mentions.map((m) => body.slice(m.start + 1, m.end).toLowerCase()))

const inlines = (
  h: H,
  list: ReadonlyArray<Inline>,
  mentioned: ReadonlySet<string>,
): Array<View.Children<Message, never>[number]> =>
  list.map((n) => {
    switch (n.type) {
      case "text":
        return n.text
      case "strong":
        return h.strong.class("font-semibold").children(inlines(h, n.children, mentioned))
      case "em":
        return h.em.children(inlines(h, n.children, mentioned))
      case "del":
        return h.del.class("line-through").children(inlines(h, n.children, mentioned))
      case "code":
        return h.code
          .class("rounded bg-current/10 px-1 py-px font-mono text-[0.9em] [overflow-wrap:anywhere]")
          .children(n.text)
      case "link":
        return h.a
          .attrs({ href: n.href, target: "_blank", rel: "noopener noreferrer" })
          .class("underline underline-offset-2")
          .children(inlines(h, n.children, mentioned))
      case "mention":
        return mentioned.has(n.handle)
          ? h.span
              .attr("dir", "ltr")
              .class("mention rounded bg-[var(--accent-soft)] px-0.5 font-medium text-[var(--mention)]")
              .children(`@${n.text ?? n.handle}`)
          : `@${n.text ?? n.handle}`
      case "br":
        return h.br
    }
  })

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" } as const

const block = (h: H, b: Block, mentioned: ReadonlySet<string>): View.Children<Message, never>[number] => {
  switch (b.type) {
    case "paragraph":
      return h.p.attr("dir", "auto").children(inlines(h, b.children, mentioned))
    case "heading":
      return h[`h${b.level}`]
        .attr("dir", "auto")
        .class(b.level === 1 ? "text-xl font-bold" : b.level === 2 ? "text-lg font-bold" : "font-semibold")
        .children(inlines(h, b.children, mentioned))
    case "code":
      return h.pre
        .attrs({ "data-lang": b.lang ?? undefined, dir: "ltr" })
        .class("overflow-x-auto rounded-lg bg-current/10 px-3 py-2 font-mono text-[13px] leading-5")
        .children(h.code.children(b.text))
    case "quote":
      return h.blockquote
        .class("flex flex-col gap-1 border-s-[3px] border-current/30 ps-3 opacity-85")
        .children(b.children.map((c) => block(h, c, mentioned)))
    case "list":
      return (b.ordered ? h.ol.attr("start", b.start === 1 ? undefined : String(b.start)) : h.ul)
        .class(b.ordered ? "list-decimal ps-6" : "list-disc ps-5", b.items.some((i) => i.checked !== null) && "ps-1")
        .children(
          b.items.map((item) =>
            item.checked === null
              ? h.li.class("[&>p]:inline").children(item.children.map((c) => block(h, c, mentioned)))
              : // A task: a read-only checkbox whose label is the item's text.
                h.li
                  .class("flex list-none items-start gap-2")
                  .children(
                    h.label
                      .class("flex items-start gap-2")
                      .children(
                        h.input
                          .attrs({ type: "checkbox" })
                          .class("mt-1 accent-current")
                          .checked(item.checked)
                          .disabled(true),
                        h.span.children(item.children.map((c) => block(h, c, mentioned))),
                      ),
                  ),
          ),
        )
    case "table":
      // Wide tables scroll inside the bubble instead of stretching it.
      return h.div
        .class("max-w-full overflow-x-auto")
        .children(
          h.table
            .class("border-collapse text-sm")
            .children(
              h.thead.children(
                h.tr.children(
                  b.header.map((cell, i) =>
                    h.th
                      .class(
                        "border border-current/20 px-2 py-1 font-semibold whitespace-nowrap",
                        ALIGN[b.align[i] ?? "left"],
                      )
                      .children(inlines(h, cell, mentioned)),
                  ),
                ),
              ),
              h.tbody.children(
                b.rows.map((row) =>
                  h.tr.children(
                    row.map((cell, i) =>
                      h.td
                        .class("border border-current/20 px-2 py-1 align-top", ALIGN[b.align[i] ?? "left"])
                        .children(inlines(h, cell, mentioned)),
                    ),
                  ),
                ),
              ),
            ),
        )
    case "hr":
      return h.hr.class("my-1 border-current/20")
  }
}

/** A message body from `parseMarkdown`, as elements. Mentions in `mentioned` are highlighted. */
export const Markdown = (h: H, blocks: ReadonlyArray<Block>, mentioned: ReadonlySet<string>) =>
  blocks.map((b) => block(h, b, mentioned))

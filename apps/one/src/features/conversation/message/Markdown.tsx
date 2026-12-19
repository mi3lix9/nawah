// Port of apps/web/src/features/conversation/markdown.ts: a body from `parseMarkdown` as elements, same classes.
import type { Block, Inline } from "@nawah/client"
import { Link } from "one"
import type { ReactNode } from "react"
import { cn } from "../../../ui/index.ts"
import { MentionButton } from "./MentionButton.tsx"

/**
 * Handles to highlight, each with the member it names: people and Bots the server resolved (their id), and Group
 * mentions such as @everyone or a role (null: highlighted, but nobody to open).
 */
export type Mentioned = ReadonlyMap<string, string | null>

/** Handles the server resolved as mentions: `@handle` at each span of the body, to the member it names. */
export const mentionedHandles = (
  body: string,
  mentions: ReadonlyArray<{ readonly memberId: string; readonly start: number; readonly end: number }>,
): Map<string, string | null> =>
  new Map(mentions.map((m) => [body.slice(m.start + 1, m.end).toLowerCase(), m.memberId]))

const inlines = (list: ReadonlyArray<Inline>, mentioned: Mentioned): ReactNode =>
  list.map((n, i) => {
    switch (n.type) {
      case "text":
        return n.text
      case "strong":
        return (
          <strong key={i} className="font-semibold">
            {inlines(n.children, mentioned)}
          </strong>
        )
      case "em":
        return <em key={i}>{inlines(n.children, mentioned)}</em>
      case "del":
        return (
          <del key={i} className="line-through">
            {inlines(n.children, mentioned)}
          </del>
        )
      case "code":
        return (
          <code key={i} className="rounded bg-current/10 px-1 py-px font-mono text-[0.9em] [overflow-wrap:anywhere]">
            {n.text}
          </code>
        )
      case "link":
        return (
          <Link
            key={i}
            href={n.href as never}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            {inlines(n.children, mentioned)}
          </Link>
        )
      case "mention": {
        const id = mentioned.get(n.handle)
        if (id) return <MentionButton key={i} id={id} label={`@${n.text ?? n.handle}`} />
        return mentioned.has(n.handle) ? (
          <span
            key={i}
            dir="ltr"
            className="mention rounded bg-[var(--accent-soft)] px-0.5 font-medium text-[var(--mention)]"
          >
            @{n.text ?? n.handle}
          </span>
        ) : (
          `@${n.text ?? n.handle}`
        )
      }
      case "br":
        return <br key={i} />
    }
  })

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" } as const

const block = (b: Block, key: number, mentioned: Mentioned): ReactNode => {
  switch (b.type) {
    case "paragraph":
      return (
        <p key={key} dir="auto">
          {inlines(b.children, mentioned)}
        </p>
      )
    case "heading": {
      const H = `h${b.level}` as "h1"
      return (
        <H
          key={key}
          dir="auto"
          className={b.level === 1 ? "text-xl font-bold" : b.level === 2 ? "text-lg font-bold" : "font-semibold"}
        >
          {inlines(b.children, mentioned)}
        </H>
      )
    }
    case "code":
      return (
        <pre
          key={key}
          data-lang={b.lang ?? undefined}
          dir="ltr"
          className="overflow-x-auto rounded-lg bg-current/10 px-3 py-2 font-mono text-[13px] leading-5"
        >
          <code>{b.text}</code>
        </pre>
      )
    case "quote":
      return (
        <blockquote key={key} className="flex flex-col gap-1 border-s-[3px] border-current/30 ps-3 opacity-85">
          {b.children.map((c, i) => block(c, i, mentioned))}
        </blockquote>
      )
    case "list": {
      const L = b.ordered ? "ol" : "ul"
      return (
        <L
          key={key}
          {...(b.ordered && b.start !== 1 ? ({ start: b.start } as object) : {})}
          className={cn(
            b.ordered ? "list-decimal ps-6" : "list-disc ps-5",
            b.items.some((i) => i.checked !== null) && "ps-1",
          )}
        >
          {b.items.map((item, n) =>
            item.checked === null ? (
              <li key={n} className="[&>p]:inline">
                {item.children.map((c, i) => block(c, i, mentioned))}
              </li>
            ) : (
              // A task: a read-only checkbox whose label is the item's text.
              <li key={n} className="flex list-none items-start gap-2">
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1 accent-current" checked={item.checked} disabled readOnly />
                  <span>{item.children.map((c, i) => block(c, i, mentioned))}</span>
                </label>
              </li>
            ),
          )}
        </L>
      )
    }
    case "table":
      // Wide tables scroll inside the bubble instead of stretching it.
      return (
        <div key={key} className="max-w-full overflow-x-auto">
          <table className="border-collapse text-sm">
            <thead>
              <tr>
                {b.header.map((cell, i) => (
                  <th
                    key={i}
                    className={cn(
                      "border border-current/20 px-2 py-1 font-semibold whitespace-nowrap",
                      ALIGN[b.align[i] ?? "left"],
                    )}
                  >
                    {inlines(cell, mentioned)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => (
                    <td
                      key={i}
                      className={cn("border border-current/20 px-2 py-1 align-top", ALIGN[b.align[i] ?? "left"])}
                    >
                      {inlines(cell, mentioned)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case "hr":
      return <hr key={key} className="my-1 border-current/20" />
  }
}

/** A message body from `parseMarkdown`, as elements. Mentions in `mentioned` are highlighted. */
export const Markdown = ({ blocks, mentioned }: { blocks: ReadonlyArray<Block>; mentioned: Mentioned }) => (
  <>{blocks.map((b, i) => block(b, i, mentioned))}</>
)

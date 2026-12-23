// Port of apps/web/src/features/conversation/markdown.ts: a body from `parseMarkdown` as elements, same classes.
import { type Block, type Inline, packLinkIn, templateLinkIn } from "@nawah/client"
import type { MessageSticker, Sticker } from "@nawah/contracts"
import { Link } from "one"
import type { ReactNode } from "react"
import { cn } from "../../../ui/index.ts"
import { InlineSticker } from "../../stickers/Sticker.tsx"
import { MentionButton } from "./MentionButton.tsx"

/**
 * Handles to highlight, each with what it names: people and Bots the server resolved (their id), Group mentions such
 * as @everyone or a role (null: highlighted, but nobody to open), and Rooms of the Group (a link to the Room).
 */
export type Mentioned = ReadonlyMap<string, string | null | { readonly room: string; readonly href: string }>

/** What the body's links do: mentions open what they name, a `#tag` searches the chat for it. */
type Ctx = {
  readonly mentioned: Mentioned
  readonly onHashtag?: ((tag: string) => void) | undefined
  /** The spans `parseMarkdown` was given; a tap on one opens its pack. */
  readonly stickers?: ReadonlyArray<MessageSticker> | undefined
  readonly onSticker?: ((sticker: Sticker) => void) | undefined
}

/** Handles the server resolved as mentions: `@handle` at each span of the body, to the member it names. */
export const mentionedHandles = (
  body: string,
  mentions: ReadonlyArray<{ readonly memberId: string; readonly start: number; readonly end: number }>,
): Map<string, string | null | { readonly room: string; readonly href: string }> =>
  new Map(mentions.map((m) => [body.slice(m.start + 1, m.end).toLowerCase(), m.memberId]))

/** A sticker pack's or a Bot template's bare link, short: the card under it says what it is, and the id is 39 letters with nowhere to wrap. */
const packLabel = (n: Extract<Inline, { type: "link" }>) => {
  const only = n.children.length === 1 ? n.children[0]! : null
  if (only?.type !== "text" || only.text !== n.href) return null
  const pack = packLinkIn(n.href)
  const id = pack ?? templateLinkIn(n.href)
  const host = n.href.replace(/^https?:\/\//, "").split("/")[0]
  return id ? `${host}/${pack ? "stickers" : "bots/t"}/…${id.slice(-4)}` : null
}

const inlines = (list: ReadonlyArray<Inline>, ctx: Ctx): ReactNode =>
  list.map((n, i) => {
    switch (n.type) {
      case "text":
        return n.text
      case "strong":
        return (
          <strong key={i} className="font-semibold">
            {inlines(n.children, ctx)}
          </strong>
        )
      case "em":
        return <em key={i}>{inlines(n.children, ctx)}</em>
      case "del":
        return (
          <del key={i} className="line-through">
            {inlines(n.children, ctx)}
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
            {packLabel(n) ?? inlines(n.children, ctx)}
          </Link>
        )
      case "mention": {
        const id = ctx.mentioned.get(n.handle)
        if (typeof id === "string") return <MentionButton key={i} id={id} label={`@${n.text ?? n.handle}`} />
        if (id)
          return (
            <Link
              key={i}
              href={id.href as never}
              dir="auto"
              className="mention rounded bg-[var(--accent-soft)] px-0.5 font-medium text-[var(--mention)] hover:underline"
            >
              @{n.text ?? id.room}
            </Link>
          )
        return ctx.mentioned.has(n.handle) ? (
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
      case "hashtag":
        return ctx.onHashtag ? (
          <button
            key={i}
            type="button"
            dir="auto"
            className="hashtag inline cursor-pointer text-[var(--mention)] hover:underline"
            onClick={() => ctx.onHashtag!(n.tag)}
          >
            #{n.tag}
          </button>
        ) : (
          `#${n.tag}`
        )
      case "sticker": {
        const at = ctx.stickers?.[n.index]
        return at ? (
          <InlineSticker key={i} sticker={at.sticker} onOpen={ctx.onSticker && (() => ctx.onSticker!(at.sticker))} />
        ) : (
          n.text
        )
      }
      case "br":
        return <br key={i} />
    }
  })

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" } as const

const block = (b: Block, key: number, ctx: Ctx): ReactNode => {
  switch (b.type) {
    case "paragraph":
      return (
        <p key={key} dir="auto">
          {inlines(b.children, ctx)}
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
          {inlines(b.children, ctx)}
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
          {b.children.map((c, i) => block(c, i, ctx))}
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
                {item.children.map((c, i) => block(c, i, ctx))}
              </li>
            ) : (
              // A task: a read-only checkbox whose label is the item's text.
              <li key={n} className="flex list-none items-start gap-2">
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1 accent-current" checked={item.checked} disabled readOnly />
                  <span>{item.children.map((c, i) => block(c, i, ctx))}</span>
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
                    {inlines(cell, ctx)}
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
                      {inlines(cell, ctx)}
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

/** A message body from `parseMarkdown`, as elements. Mentions in `mentioned` are highlighted; tags call `onHashtag`. */
export const Markdown = ({
  blocks,
  mentioned,
  onHashtag,
  stickers,
  onSticker,
}: {
  blocks: ReadonlyArray<Block>
  mentioned: Mentioned
  onHashtag?: (tag: string) => void
  stickers?: ReadonlyArray<MessageSticker>
  onSticker?: (sticker: Sticker) => void
}) => <>{blocks.map((b, i) => block(b, i, { mentioned, onHashtag, stickers, onSticker }))}</>

// A message's words, from `parseMarkdown`, as elements.
import { type Block, type Inline, packLinkIn, tClient, templateLinkIn } from "@nawah/client"
import { DELETED_HANDLE, type MessageSticker, type Sticker } from "@nawah/contracts"
import { Link } from "one"
import { memo, type ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { cn, Icon, KeepLive, pressRow } from "../../../ui/index.ts"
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
  /** Goes at the end of `last`'s words. */
  readonly tail?: ReactNode
  readonly last?: Block | undefined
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

/** Its words, for how long they are. */
const textOf = (list: ReadonlyArray<Inline>): string =>
  list
    .map((n) =>
      "children" in n
        ? textOf(n.children)
        : n.type === "br"
          ? " "
          : n.type === "hashtag"
            ? n.tag
            : (n.text ?? ("handle" in n ? n.handle : "")),
    )
    .join("")
/** A cell this short isn't broken into lines. */
const ONE_LINE = 28

/** What ends a phrase, right after a name or a #tag. */
const STOPS = /^[.,;:!?…)\]}»”’"'،؛؟]+/
/** The stops after the control at `i`. On the web a control is a box that a line may break after: "." would stand alone. */
const stopsAfter = (list: ReadonlyArray<Inline>, i: number): string => {
  const [at, next] = [list[i], list[i + 1]]
  if (process.env.ONE_PLATFORM !== "web" || (at?.type !== "mention" && at?.type !== "hashtag")) return ""
  return next?.type === "text" ? (STOPS.exec(next.text)?.[0] ?? "") : ""
}

const inlines = (list: ReadonlyArray<Inline>, ctx: Ctx): ReactNode =>
  list.map((n, i) => {
    const stops = stopsAfter(list, i)
    if (stops === "") return inline(list, n, i, ctx)
    const control = inline(list, n, i, ctx)
    // Nobody's name, or a tag that leads nowhere: text like the rest.
    if (typeof control === "string") return control + stops
    return (
      <span key={i} className="whitespace-nowrap [&>*]:max-w-full [&>*]:whitespace-normal">
        {control}
        {stops}
      </span>
    )
  })

const inline = (list: ReadonlyArray<Inline>, n: Inline, i: number, ctx: Ctx): ReactNode => {
  switch (n.type) {
    case "text":
      return n.text.slice(stopsAfter(list, i - 1).length)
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
        <code key={i} className="rounded bg-current/10 px-1 py-px font-mono text-sub wrap-anywhere">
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
      if (typeof id === "string")
        return (
          <MentionButton
            key={i}
            id={id}
            label={`@${n.handle === DELETED_HANDLE ? tClient("who.deleted") : (n.text ?? n.handle)}`}
          />
        )
      if (id)
        return (
          <Link
            key={i}
            href={id.href as never}
            dir="auto"
            className={cn("mention rounded-tight font-semibold text-mention hover:underline", pressRow)}
          >
            @{n.text ?? id.room}
          </Link>
        )
      return ctx.mentioned.has(n.handle) ? (
        <span key={i} dir="ltr" className="mention font-semibold text-mention">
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
          className="hashtag inline cursor-pointer text-mention hover:underline"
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
}

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" } as const

const block = (b: Block, key: number, ctx: Ctx): ReactNode => {
  switch (b.type) {
    case "paragraph":
      return (
        <p key={key} dir="auto">
          {inlines(b.children, ctx)}
          {ctx.last === b ? ctx.tail : null}
        </p>
      )
    case "heading": {
      const H = `h${b.level}` as "h1"
      return (
        <H
          key={key}
          dir="auto"
          className={b.level === 1 ? "text-title font-bold" : b.level === 2 ? "text-name font-bold" : "font-semibold"}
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
          // It scrolls sideways, so the keyboard has to reach it.
          tabIndex={0}
          role="region"
          aria-label={t("format.codeblock")}
          className="overflow-x-auto rounded-tight bg-current/10 px-3 py-2 font-mono text-meta"
        >
          <KeepLive />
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
        // The numbers are drawn here: Android starts every list at 1.
        <L
          key={key}
          dir="auto"
          {...(b.ordered && b.start !== 1 ? ({ start: b.start } as object) : {})}
          className="flex list-none flex-col"
        >
          {b.items.map((item, n) => (
            <li key={n} className="flex items-start gap-2">
              {item.checked === null ? (
                <span aria-hidden="true" className="shrink-0">
                  {b.ordered ? `${b.start + n}.` : "•"}
                </span>
              ) : (
                <span
                  role="img"
                  aria-label={t(item.checked ? "todo.done" : "todo.open")}
                  className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-tight border border-current"
                >
                  {item.checked ? <Icon name="check" size={12} /> : null}
                </span>
              )}
              <div className="min-w-0 flex-1">{item.children.map((c, i) => block(c, i, ctx))}</div>
            </li>
          ))}
        </L>
      )
    }
    case "table":
      // Wide tables scroll inside the bubble instead of stretching it.
      return (
        <div key={key} tabIndex={0} role="region" aria-label={t("talk.table")} className="max-w-full overflow-x-auto">
          <KeepLive />
          <table className="border-collapse text-sub">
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
                      // A few words stay on one line: the table scrolls before its words break.
                      className={cn(
                        "border border-current/20 px-2 py-1 align-top",
                        textOf(cell).length <= ONE_LINE ? "whitespace-nowrap" : "min-w-50",
                        ALIGN[b.align[i] ?? "left"],
                      )}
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

const sameMentioned = (a: Mentioned, b: Mentioned) =>
  a === b ||
  (a.size === b.size &&
    [...a].every(([handle, x]) => {
      const y = b.get(handle)
      return x === y || (typeof x === "object" && typeof y === "object" && x?.href === y?.href && x?.room === y?.room)
    }))

/** One block of the body, drawn again only when it says something else: a Bot's long answer grows at its end. */
const BlockView = memo(
  ({ b, ctx }: { b: Block; ctx: Ctx }) => block(b, 0, ctx),
  (was, now) =>
    was.b === now.b &&
    was.ctx.last !== was.b &&
    now.ctx.last !== now.b &&
    was.ctx.onHashtag === now.ctx.onHashtag &&
    was.ctx.onSticker === now.ctx.onSticker &&
    was.ctx.stickers === now.ctx.stickers &&
    sameMentioned(was.ctx.mentioned, now.ctx.mentioned),
)

/** A message body from `parseMarkdown`, as elements. Mentions in `mentioned` are highlighted; tags call `onHashtag`. */
export const Markdown = ({
  blocks,
  mentioned,
  onHashtag,
  stickers,
  onSticker,
  tail,
}: {
  blocks: ReadonlyArray<Block>
  mentioned: Mentioned
  onHashtag?: (tag: string) => void
  stickers?: ReadonlyArray<MessageSticker>
  onSticker?: (sticker: Sticker) => void
  /** Follows the last word, when the last block is a paragraph. */
  tail?: ReactNode
}) => {
  const ctx = { mentioned, onHashtag, stickers, onSticker, tail, last: blocks.at(-1) }
  return (
    <>
      {blocks.map((b, i) => (
        <BlockView key={i} b={b} ctx={ctx} />
      ))}
    </>
  )
}

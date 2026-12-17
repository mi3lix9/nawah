import { MAX_BODY, type Message as ChatMessage } from "@nawah/contracts"
import { Avatar, BotBadge, Button, Icon, IconButton, type IconName, Menu, MenuItem } from "@nawah/ui"
import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model, Pending } from "../../app/model.ts"
import { AppRoute, groupHref } from "../../app/route.ts"
import {
  botDot,
  customOf,
  dayLabel,
  directory,
  presenceOf,
  presenceWords,
  sameDay,
  timeLabel,
  type Who,
  whoOf,
} from "../../app/select.ts"
import {
  type Format,
  firstUnread,
  latestReadFaces,
  messageReceipt,
  parseMarkdown,
  type ReceiptState,
  sameId,
} from "@nawah/client"
import type { ConversationView } from "@nawah/client"
import { ApprovalCard, BotHeader, NeedsYouStrip, StepsChip, StepsDetails } from "../bot/view.ts"
import { GroupMenu, GroupMenuButton } from "../group/menu.ts"
import { GroupAvatar } from "../group/photo.ts"
import { type EditorEvent, LiveEditor } from "./editor.ts"
import { Markdown, mentionedHandles } from "./markdown.ts"
import { draftTarget, mentionCandidates, mentionMembers, mentionQuery, overLimit, pendingIn } from "./update.ts"

type H = Html.H<Message>

const QUICK = ["👍", "❤️", "😂", "🎉", "👀"]
const ConversationHeader = (h: H, model: Model, view: ConversationView) => {
  const c = view.conversation
  const back = (href: string) =>
    h.a
      .attrs({ href, "aria-label": "Back" })
      .class(
        "-ml-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--hover)] md:hidden",
      )
      .children(Icon(h, "back", 20))
  if (c.kind === "bot-chat") return BotHeader(h, model, view, back(AppRoute.Home.href()))
  if (c.kind === "room") {
    const group = c.groupId ? model.store.groups[c.groupId] : undefined
    const room = group?.rooms.find((r) => r.room.conversationId === c.id)?.room
    const single = group?.rooms.length === 1
    return h.header.class("relative flex items-center gap-3 border-b border-[var(--rule)] px-4 py-3").children(
      back(single || !group ? AppRoute.Home.href() : groupHref(group.group.id)),
      single && group
        ? GroupAvatar(h, model, group.group, 40)
        : h.span
            .class("flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-2)] text-[var(--muted)]")
            .children(Icon(h, "hash", 20)),
      h.div
        .class("min-w-0")
        .children(
          h.h2
            .class("truncate text-[17px] font-semibold")
            .children(single && group ? group.group.name : (room?.name ?? "room")),
          h.p
            .class("truncate text-xs text-[var(--muted)]")
            .children(
              single
                ? `${view.members.people.length} member${view.members.people.length === 1 ? "" : "s"}`
                : [group?.group.name, room?.topic].filter(Boolean).join(" · "),
            ),
        ),
      // A one-room Group has no rooms sidebar, so its menu lives here.
      single && group ? [h.span.class("flex-1"), GroupMenuButton(h, model), GroupMenu(h, model, group)] : null,
    )
  }
  const other = view.members.people.find((p) => !sameId(p.person.id, model.store.me?.person.id))
  const presence = other ? presenceOf(model.store, other) : "offline"
  const custom = other ? customOf(model.store, other) : null
  return h.header
    .class("flex items-center gap-3 border-b border-[var(--rule)] px-4 py-3")
    .children(
      back(AppRoute.Home.href()),
      other
        ? Avatar(h, { name: other.person.displayName, color: other.person.avatarColor, size: 40, dot: presence })
        : null,
      h.div
        .class("min-w-0")
        .children(
          h.h2.class("truncate text-[17px] font-semibold").children(other?.person.displayName ?? "Chat"),
          h.p
            .class("truncate text-xs text-[var(--muted)]")
            .children(
              [presenceWords(presence), custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null]
                .filter(Boolean)
                .join(" · "),
            ),
        ),
    )
}

const Reactions = (h: H, model: Model, m: ChatMessage) =>
  m.reactions.length === 0
    ? null
    : h.div.class("mt-1 flex flex-wrap gap-1").children(
        m.reactions.map((r) => {
          const mine = r.memberIds.some((id) => sameId(id, model.store.me?.person.id))
          return h.button
            .attrs({
              type: "button",
              "aria-pressed": mine ? "true" : "false",
              "aria-label": `${r.emoji} ${r.memberIds.length}`,
            })
            .class(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
              mine ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--rule)] bg-[var(--surface)]",
            )
            .on("click", Message.ClickedReact({ messageId: m.id, emoji: r.emoji, on: !mine }))
            .children(r.emoji, h.span.class("text-[var(--muted)]").children(String(r.memberIds.length)))
        }),
      )

/** Receipt glyphs: one check (sent), two (delivered, read), a clock (not sent yet). */
const GLYPHS = {
  sent: ["M5 12.5l4 4L19 6.5"],
  delivered: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  read: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  pending: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
} as const
const RECEIPT_WORDS = { sent: "Sent", delivered: "Delivered", read: "Read", pending: "Sending" } as const

const Glyph = (h: H, state: keyof typeof GLYPHS, size = 16) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      width: String(size),
      height: String(size),
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    })
    .children(GLYPHS[state].map((d) => h.path.attr("d", d)))

/**
 * The time and checks in my bubble's bottom-right corner. Every box has a fixed size (in a room,
 * the faces box too, on every message), so a receipt arriving never moves anything.
 */
const Meta = (
  h: H,
  model: Model,
  o: {
    readonly time: string | null
    readonly state: ReceiptState | "pending" | null
    readonly room: boolean
    readonly faces?: ReturnType<typeof latestReadFaces>
  },
) => {
  const dir = directory(model.store)
  const faces = o.faces
  const names = faces?.memberIds.map((id) => whoOf(dir, id).name) ?? []
  return h.span
    .attr("data-meta", "")
    .class("-mb-0.5 flex h-4 shrink-0 items-center justify-end gap-1 self-end text-[11px] leading-4 tabular-nums")
    .children(
      o.room
        ? h.span
            .attrs({
              "data-faces": "",
              "aria-label": faces
                ? `Read by ${names.join(", ")}${faces.more ? ` and ${faces.more} more` : ""}`
                : undefined,
            })
            .class("flex h-4 w-12 items-center justify-end")
            .children(
              faces
                ? [
                    ...faces.memberIds.map((id) => {
                      const w = whoOf(dir, id)
                      return h.span
                        .class("-ml-1.5 rounded-full ring-1 ring-[var(--accent)] first:ml-0")
                        .children(Avatar(h, { name: w.name, color: w.color, size: 14, bot: w.bot }))
                    }),
                    faces.more > 0 ? h.span.class("ml-0.5 text-[10px] opacity-80").children(`+${faces.more}`) : null,
                  ]
                : null,
            )
        : null,
      o.time ? h.time.class("opacity-75").children(o.time) : null,
      h.span
        .attrs({
          "data-receipt": o.state ?? "none",
          role: o.state ? "img" : undefined,
          "aria-label": o.state ? RECEIPT_WORDS[o.state] : undefined,
        })
        .class(
          "inline-flex h-4 w-4 items-center justify-center",
          o.state === "read" ? "text-[var(--read)]" : "opacity-60",
        )
        .children(o.state ? Glyph(h, o.state) : null),
    )
}

/** The menu's first item for my message: who has it. A chat says when; a room, how many read. */
const ReadBy = (h: H, model: Model, m: ChatMessage) => {
  const conv = model.store.conversations[m.conversationId]
  const rb = model.ui.readBy?.messageId === m.id ? model.ui.readBy : null
  const list = rb?.list ?? null
  const dir = directory(model.store)
  const when = (r: { readonly readAt: number | null; readonly deliveredAt: number | null }) =>
    r.readAt !== null
      ? `Read ${timeLabel(r.readAt)}`
      : r.deliveredAt !== null
        ? `Delivered ${timeLabel(r.deliveredAt)}`
        : ""
  const label =
    conv?.conversation.kind === "room"
      ? `${(conv.receipts ?? []).filter((r) => r.readSeq >= m.seq).length} read`
      : list === null
        ? "Loading…"
        : list[0]
          ? when(list[0]) || "Sent"
          : "Sent"
  return h.div
    .attr("data-read-by", "")
    .class("border-b border-[var(--rule)] pb-1")
    .children(
      h.button
        .attrs({ type: "button", role: "menuitem", "aria-expanded": rb?.open ? "true" : "false", title: "Read by" })
        .class("flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[var(--hover)]")
        .on("click", Message.ToggledReadBy())
        .children(
          Glyph(h, "read"),
          h.span.class("flex-1").children(label),
          Icon(h, rb?.open ? "chevronDown" : "chevronRight", 14),
        ),
      rb?.open
        ? h.div
            .attrs({ role: "group", "aria-label": "Read by" })
            .class("max-h-56 overflow-y-auto")
            .children(
              list === null
                ? h.p.attr("role", "status").class("px-3 py-2 text-[var(--muted)]").children("Loading…")
                : list.map((r) => {
                    const w = whoOf(dir, r.memberId)
                    return h.div
                      .key(r.memberId)
                      .attrs({ role: "menuitem", "aria-disabled": "true" })
                      .class("flex items-center gap-2 px-3 py-1.5")
                      .children(
                        Avatar(h, { name: w.name, color: w.color, size: 24, bot: w.bot }),
                        h.span.class("min-w-0 flex-1 truncate").children(w.name),
                        h.span.class("text-xs text-[var(--muted)] tabular-nums").children(when(r)),
                      )
                  }),
            )
        : null,
    )
}

const Actions = (h: H, model: Model, m: ChatMessage, inThread: boolean, menuUp: boolean, mine: boolean) => {
  const open = model.ui.menuFor === m.id
  const readBy = open && !inThread && messageReceipt(model.store, m.conversationId, m) !== null
  return h.div
    .class(
      "absolute -top-4 z-10 flex items-center rounded-full border border-[var(--rule)] bg-[var(--bg)] p-0.5 shadow-sm",
      // Opposite the bubble, so it covers no name or text; hidden, it mustn't catch clicks meant for the row above.
      mine ? "left-4" : "right-4",
      open
        ? "opacity-100"
        : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100",
    )
    .children(
      h.button
        .attrs({ type: "button", "aria-label": "React with 👍", title: "React with 👍" })
        .class("h-7 w-7 rounded-full text-sm hover:bg-[var(--hover)]")
        .on("click", Message.ClickedReact({ messageId: m.id, emoji: "👍", on: true }))
        .children("👍"),
      inThread
        ? null
        : IconButton(h, { label: "Reply in thread", icon: "thread", size: 16 })
            .class("h-7 w-7")
            .on("click", Message.ClickedOpenThread({ rootId: m.id })),
      IconButton(h, { label: "More actions", icon: "more", size: 16 })
        .class("h-7 w-7")
        .attrs({ "aria-haspopup": "menu", "aria-expanded": open ? "true" : "false" })
        .on("click", Message.ToggledMessageMenu({ messageId: m.id })),
      open
        ? Menu(h, "Message actions")
            // Near the composer it opens upward, so it isn't cut off.
            .class("absolute", menuUp ? "bottom-8" : "top-8", mine ? "left-0" : "right-0", readBy && "w-72")
            .children(
              readBy ? ReadBy(h, model, m) : null,
              h.div.class("flex gap-0.5 px-2 py-1").children(
                QUICK.map((e) =>
                  h.button
                    .attrs({ type: "button", role: "menuitem", "aria-label": `React with ${e}` })
                    .class("h-8 w-8 rounded-full text-lg hover:bg-[var(--hover)]")
                    .on("click", Message.ClickedReact({ messageId: m.id, emoji: e, on: true }))
                    .children(e),
                ),
              ),
              mine && m.kind === "text"
                ? MenuItem(h, { label: "Edit", icon: "edit" }).on("click", Message.ClickedEdit({ messageId: m.id }))
                : null,
              mine
                ? MenuItem(h, { label: "Delete for everyone", icon: "trash", danger: true }).on(
                    "click",
                    Message.ClickedDelete({ messageId: m.id }),
                  )
                : null,
            )
        : null,
    )
}

/** Says how far over the limit `text` is, or nothing. */
const TooLong = (h: H, text: string) =>
  overLimit(text)
    ? h.p
        .attr("role", "alert")
        .class("px-1 text-sm text-[var(--danger)]")
        .children(
          `Too long: ${text.trim().length.toLocaleString("en-US")} / ${MAX_BODY.toLocaleString("en-US")} characters`,
        )
    : null

const Body = (
  h: H,
  model: Model,
  m: ChatMessage,
  mine: boolean,
  first: boolean,
  meta: ReturnType<typeof Meta> | null,
) => {
  if (m.deletedAt !== null)
    return h.p
      .class("rounded-2xl border border-[var(--rule)] px-3 py-1.5 text-sm text-[var(--muted)] italic")
      .children("Message deleted")
  const e = model.ui.editing
  if (e && e.messageId === m.id) {
    return h.form
      .class("mt-1 flex flex-col gap-2")
      .on("submit", Message.SubmittedEdit(), { preventDefault: true })
      .children(
        h.textarea
          .attrs({ "aria-label": "Edit message", rows: "2" })
          .class(
            "w-full min-w-72 resize-none rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] p-2 text-[15px] outline-none focus:border-[var(--accent)]",
          )
          .value(e.body)
          .on("input", ({ value }) => Message.ChangedEdit({ body: value }))
          .on("keydown", (k) => (k.key === "Enter" && !k.shift && !k.composing ? Message.SubmittedEdit() : undefined), {
            preventDefault: true,
          }),
        TooLong(h, e.body),
        h.div
          .class("flex gap-2")
          .children(
            Button(h, "primary").attr("type", "submit").class("h-8").disabled(overLimit(e.body)).children("Save"),
            Button(h, "ghost").class("h-8").on("click", Message.CancelledEdit()).children("Cancel"),
          ),
      )
  }
  if (m.kind === "approval" && m.ref) return ApprovalCard(h, model, m)
  if (m.kind === "bot-reply" && m.body === "" && m.streaming) {
    return Bubble(h, mine, true).class("caret text-[var(--muted)]").children("Thinking")
  }
  return Bubble(h, mine, first)
    .class(m.streaming && "caret")
    .children(
      Markdown(h, parseMarkdown(m.body), mentionedHandles(m.body, m.mentions)),
      m.editedAt !== null ? h.span.class("text-xs opacity-70").children("(edited)") : null,
      meta,
    )
}

/** Mine on the right in the accent color, others on the left; the first of a run gets a tail corner. */
const Bubble = (h: H, mine: boolean, first: boolean) =>
  h.div
    .attr("data-bubble", "")
    .class(
      "flex max-w-full min-w-0 flex-col gap-1.5 rounded-2xl px-3 py-1.5 text-[15px] leading-relaxed break-words",
      mine ? "bubble-me bg-[var(--accent)] text-[var(--accent-ink)]" : "bg-[var(--surface-2)] text-[var(--ink)]",
      first && (mine ? "rounded-tr-md" : "rounded-tl-md"),
    )

export const MessageRow = (
  h: H,
  model: Model,
  m: ChatMessage,
  o: { readonly grouped: boolean; readonly inThread: boolean; readonly menuUp?: boolean },
) => {
  const dir = directory(model.store)
  const who = whoOf(dir, m.authorId)
  const bot = model.store.bots.find((b) => sameId(b.bot.id, m.authorId))
  const mine = sameId(m.authorId, model.store.me?.person.id)
  const room = model.store.conversations[m.conversationId]?.conversation.kind === "room"
  const faces = o.inThread || !room ? null : latestReadFaces(model.store, m.conversationId)
  // My bubble carries its own time (and, in the main flow, the checks), so my header row goes.
  const meta = mine
    ? Meta(h, model, {
        time: timeLabel(m.createdAt),
        state: o.inThread ? null : messageReceipt(model.store, m.conversationId, m),
        room: room && !o.inThread,
        faces: faces?.messageId === m.id ? faces : null,
      })
    : null
  return h.li
    .key(m.id)
    .attrs({
      "aria-label": `${who.name}, ${timeLabel(m.createdAt)}`,
      "aria-current": !o.inThread && model.ui.threadRootId === m.id ? "true" : undefined,
      "data-side": mine ? "me" : "other",
    })
    .class(
      "group relative flex gap-2 px-4",
      mine && "flex-row-reverse",
      o.grouped ? "py-0.5" : "pt-2.5 pb-0.5",
      !o.inThread && model.ui.threadRootId === m.id && "bg-[var(--selected)]",
    )
    .children(
      mine
        ? null
        : h.div.class("w-8 shrink-0 pt-0.5").children(
            o.grouped
              ? null
              : Avatar(h, {
                  name: who.name,
                  color: who.color,
                  size: 32,
                  bot: who.bot,
                  dot: bot ? botDot(model.store, bot) : null,
                }),
          ),
      h.div
        .class(
          "flex max-w-[min(85%,42rem)] min-w-0 flex-col",
          mine ? "items-end" : "items-start",
          m.kind === "approval" && "w-full",
        )
        // Right-click opens the message menu, as in Telegram.
        .on(
          "contextmenu",
          () =>
            m.deletedAt === null && m.kind !== "approval" ? Message.OpenedMessageMenu({ messageId: m.id }) : undefined,
          { preventDefault: m.deletedAt === null && m.kind !== "approval" },
        )
        .children(
          o.grouped || (mine && m.deletedAt === null)
            ? null
            : h.div
                .class("flex items-baseline gap-2 px-1 pb-0.5")
                .children(
                  mine
                    ? null
                    : h.span.class("text-[13px] font-semibold", who.bot && "text-[var(--bot)]").children(who.name),
                  who.bot ? BotBadge(h) : null,
                  h.time.class("text-xs text-[var(--muted)]").children(timeLabel(m.createdAt)),
                ),
          Body(h, model, m, mine, !o.grouped, meta),
          Reactions(h, model, m),
          m.kind === "bot-reply" ? (o.inThread ? StepsDetails(h, model, m) : StepsChip(h, model, m)) : null,
          m.kind !== "bot-reply" && m.replyCount > 0 && !o.inThread
            ? h.button
                .attr("type", "button")
                .class(
                  "mt-1 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-sm font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]",
                )
                .on("click", Message.ClickedOpenThread({ rootId: m.id }))
                .children(
                  Icon(h, "thread", 14),
                  `${m.replyCount} ${m.replyCount === 1 ? "reply" : "replies"}`,
                  m.threadTitle
                    ? h.span.class("max-w-64 truncate font-normal text-[var(--ink-2)]").children(`· ${m.threadTitle}`)
                    : null,
                )
            : null,
          m.alsoSentToRoom && !o.inThread
            ? h.p.class("px-1 text-xs text-[var(--muted)]").children("Replied in a thread")
            : null,
        ),
      m.deletedAt === null && m.kind !== "approval" ? Actions(h, model, m, o.inThread, o.menuUp ?? false, mine) : null,
    )
}

export const PendingRow = (h: H, model: Model, p: Pending) =>
  h.li
    .key(p.clientId)
    .attr("data-side", "me")
    .class("flex flex-col items-end gap-0.5 px-4 py-0.5 opacity-70")
    .children(
      Bubble(h, true, false)
        .class("max-w-[min(85%,42rem)] whitespace-pre-wrap")
        .children(p.body, p.failed ? null : Meta(h, model, { time: null, state: "pending", room: false })),
      p.failed
        ? h.p.class("text-xs text-[var(--danger)]").children(
            "Not sent · ",
            h.button
              .attr("type", "button")
              .class("font-semibold underline")
              .on("click", Message.ClickedRetry({ clientId: p.clientId }))
              .children("Retry"),
          )
        : null,
    )
/** Day dividers, the "N new messages" divider and author grouping (same author, within 5 minutes, plain messages). */
export const MessageList = (
  h: H,
  model: Model,
  list: ReadonlyArray<ChatMessage>,
  o: { readonly inThread: boolean; readonly unread?: { readonly messageId: string; readonly count: number } | null },
) => {
  const now = Date.now()
  return list.flatMap((m, i) => {
    const prev = list[i - 1]
    const newDay = !prev || !sameDay(prev.createdAt, m.createdAt)
    const grouped =
      !newDay &&
      prev !== undefined &&
      prev.authorId === m.authorId &&
      m.createdAt - prev.createdAt < 5 * 60_000 &&
      prev.kind === "text" &&
      m.kind === "text"
    const row = MessageRow(h, model, m, { grouped, inThread: o.inThread, menuUp: i >= list.length - 3 })
    const unread =
      o.unread?.messageId === m.id
        ? h.li
            .key("unread-divider")
            .attrs({ id: "unread-divider", role: "separator" })
            .class("flex scroll-mt-2 items-center gap-3 px-4 py-2")
            .children(
              h.span.class("h-px flex-1 bg-[var(--accent)] opacity-40"),
              h.span
                .class("rounded-full bg-[var(--accent-soft)] px-3 py-0.5 text-xs font-semibold text-[var(--accent)]")
                .children(`${o.unread.count} new message${o.unread.count === 1 ? "" : "s"}`),
              h.span.class("h-px flex-1 bg-[var(--accent)] opacity-40"),
            )
        : null
    const rows = unread ? [unread, row] : [row]
    return newDay
      ? [
          h.li
            .key(`day-${m.id}`)
            .attr("role", "separator")
            .class("flex items-center gap-3 px-4 py-3")
            .children(
              h.span.class("h-px flex-1 bg-[var(--rule)]"),
              h.span
                .class("rounded-full border border-[var(--rule)] px-3 py-0.5 text-xs font-medium text-[var(--muted)]")
                .children(dayLabel(m.createdAt, now)),
              h.span.class("h-px flex-1 bg-[var(--rule)]"),
            ),
          ...rows,
        ]
      : rows
  })
}

const TypingLine = (h: H, model: Model, conversationId: string) => {
  const dir = directory(model.store)
  const ids = Object.keys(model.store.typing[conversationId] ?? {}).filter(
    (id) => !sameId(id, model.store.me?.person.id),
  )
  return h.p
    .attrs({ "aria-live": "polite" })
    .class("h-5 px-5 text-xs text-[var(--muted)]")
    .children(
      ids.length === 0
        ? ""
        : `${ids.map((id) => whoOf(dir, id).name.split(" ")[0]).join(", ")} ${ids.length === 1 ? "is" : "are"} typing…`,
    )
}

type FormatTool = { readonly format: Format; readonly label: string; readonly icon: IconName; readonly keys?: string }
const INLINE_TOOLS: ReadonlyArray<FormatTool> = [
  { format: "bold", label: "Bold", icon: "bold", keys: "⌘B" },
  { format: "italic", label: "Italic", icon: "italic", keys: "⌘I" },
  { format: "strike", label: "Strike", icon: "strike", keys: "⌘⇧X" },
  { format: "code", label: "Code", icon: "code", keys: "⌘E" },
  { format: "link", label: "Link", icon: "link", keys: "⌘K" },
]
const BLOCK_TOOLS: ReadonlyArray<FormatTool> = [
  { format: "bullet", label: "Bullets", icon: "bullets" },
  { format: "numbered", label: "Numbers", icon: "numbers" },
  { format: "quote", label: "Quote", icon: "quote" },
  { format: "codeblock", label: "Code block", icon: "codeBlock" },
]

const ToolButton = (h: H, key: string, t: FormatTool) =>
  h.button
    .attrs({ type: "button", "aria-label": t.label, title: t.keys ? `${t.label} (${t.keys})` : t.label })
    .class("inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-2)] hover:bg-[var(--hover)]")
    // Keep the editor's selection: the button mustn't take focus.
    .on("mousedown", Message.Ignored(), { preventDefault: true })
    .on("click", Message.ClickedFormat({ key, format: t.format }))
    .children(Icon(h, t.icon, 16))

const editorEvent = (key: string) => (e: EditorEvent) => {
  switch (e._tag) {
    case "Input":
      return Message.ChangedDraft({ key, value: e.text })
    case "Select":
      return Message.SelectedDraft({ key, start: e.start, end: e.end, x: e.x, y: e.y })
    case "Format":
      return Message.ClickedFormat({ key, format: e.format })
    case "Key":
      return Message.PressedComposerKey({ key: e.key, draftKey: key })
    case "Submit":
      return Message.SubmittedDraft({ draftKey: key })
  }
}

export const Composer = (
  h: H,
  model: Model,
  o: { readonly draftKey: string; readonly placeholder: string; readonly alsoSendLabel: string | null },
) => {
  const draft = model.ui.drafts[o.draftKey] ?? ""
  const target = draftTarget(model, o.draftKey)
  const q = mentionQuery(draft)
  const candidates: ReadonlyArray<Who> =
    q && target
      ? mentionCandidates(mentionMembers(model, target.conversationId), q.query, model.store.me?.person.id ?? null)
      : []
  const index = Math.min(model.ui.mentionIndex, Math.max(0, candidates.length - 1))
  const listId = `mentions-${o.draftKey.replace(/[^a-z0-9]/gi, "")}`
  const at = model.ui.selection?.key === o.draftKey ? model.ui.selection : null
  const full = model.ui.fullEditor === o.draftKey
  const send = h.button
    .attrs({ type: "submit", "aria-label": "Send", title: full ? "Send (⌘Enter)" : "Send (Enter)" })
    .class(
      "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-40",
    )
    .disabled(draft.trim() === "" || overLimit(draft))
    .children(Icon(h, "send", 17))
  const expand = IconButton(h, {
    label: full ? "Collapse editor" : "Expand editor",
    icon: full ? "collapse" : "expand",
    size: 16,
  })
    .class("h-9 w-9 shrink-0")
    .on("click", Message.ToggledFullEditor({ key: o.draftKey }))
  // The text is the Markdown source, styled as it's typed (markers dimmed). The mount owns its DOM.
  const editor = h.div
    .attrs({
      contenteditable: "plaintext-only",
      role: "textbox",
      "aria-multiline": "true",
      "aria-label": o.placeholder,
      "data-placeholder": o.placeholder,
      "aria-autocomplete": "list",
      "aria-controls": candidates.length > 0 ? listId : undefined,
      "aria-expanded": candidates.length > 0 ? "true" : "false",
    })
    .class(
      "md-editor min-w-0 flex-1 overflow-y-auto py-1.5 text-[15px] leading-6 break-words whitespace-pre-wrap outline-none focus-visible:outline-none",
      full ? "min-h-[40vh] max-h-[65vh] px-1" : "max-h-48 min-h-9",
    )
    .onMount(
      LiveEditor({
        key: o.draftKey,
        text: draft,
        sel: at && { start: at.start, end: at.end },
        picking: candidates.length > 0,
        multiline: full,
      }).pipe(Mount.map(editorEvent(o.draftKey))),
    )
  const menu =
    at && at.start < at.end && !full
      ? h.div
          .attrs({ role: "toolbar", "aria-label": "Format" })
          .class(
            "absolute z-30 flex -translate-x-1/2 -translate-y-full items-center gap-0.5 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-0.5 shadow-[var(--shadow)]",
          )
          .style({ left: `${Math.max(90, at.x)}px`, top: `${at.y - 6}px` })
          .children(INLINE_TOOLS.map((t) => ToolButton(h, o.draftKey, t)))
      : null
  const form = h.form
    .class(
      full
        ? "relative flex flex-col gap-2"
        : "relative flex items-end gap-1 rounded-3xl border border-[var(--rule-strong)] bg-[var(--bg)] py-1.5 pr-1.5 pl-4 focus-within:border-[var(--accent)]",
    )
    .on("submit", Message.SubmittedDraft({ draftKey: o.draftKey }), { preventDefault: true })
    .children(
      full
        ? [
            h.div
              .attrs({ role: "toolbar", "aria-label": "Formatting" })
              .class("flex flex-wrap items-center gap-0.5 border-b border-[var(--rule)] pb-2")
              .children(
                INLINE_TOOLS.map((t) => ToolButton(h, o.draftKey, t)),
                h.span.class("mx-1 h-5 w-px bg-[var(--rule)]"),
                BLOCK_TOOLS.map((t) => ToolButton(h, o.draftKey, t)),
                h.span.class("flex-1"),
                expand,
              ),
            editor,
            h.div
              .class("flex items-center justify-end gap-2")
              .children(h.span.class("text-xs text-[var(--muted)]").children("⌘Enter to send"), send),
          ]
        : [editor, expand, send],
      menu,
    )
  return h.div.class("relative shrink-0 px-3 pb-3").children(
    candidates.length > 0
      ? h.ul
          .attrs({ id: listId, role: "listbox", "aria-label": "Mention someone" })
          .class(
            "absolute right-3 bottom-full left-3 z-20 mb-1 overflow-hidden rounded-2xl border border-[var(--rule)] bg-[var(--bg)] py-1 shadow-[var(--shadow)]",
          )
          .children(
            candidates.map((w, i) =>
              h.li.key(w.id).children(
                h.button
                  .attrs({ type: "button", role: "option", "aria-selected": i === index ? "true" : "false" })
                  .class(
                    "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm",
                    i === index ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]",
                  )
                  .on("mousedown", Message.Ignored(), { preventDefault: true })
                  .on("click", Message.PickedMention({ draftKey: o.draftKey, handle: w.handle }))
                  .children(
                    Avatar(h, { name: w.name, color: w.color, size: 26, bot: w.bot }),
                    h.span.class("font-medium").children(w.name),
                    w.bot ? BotBadge(h) : null,
                    h.span.class("text-[var(--muted)]").children(`@${w.handle}`),
                  ),
              ),
            ),
          )
      : null,
    o.alsoSendLabel
      ? h.label
          .class("mb-2 flex items-center gap-2 px-1 text-sm text-[var(--ink-2)]")
          .children(
            h.input.attr("type", "checkbox").checked(model.ui.alsoSendToRoom).on("change", Message.ToggledAlsoSend()),
            o.alsoSendLabel,
          )
      : null,
    TooLong(h, draft),
    full
      ? // The full editor: a large panel over the page; the draft is the same one.
        h.div
          .class("fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4")
          .children(
            h.div
              .attrs({ role: "dialog", "aria-modal": "true", "aria-label": "Write a message" })
              .class(
                "flex w-full max-w-3xl flex-col rounded-2xl border border-[var(--rule)] bg-[var(--bg)] p-3 shadow-[var(--shadow)]",
              )
              .children(form),
          )
      : form,
  )
}

export const ConversationPane = (h: H, model: Model, conversationId: string) => {
  const view = model.store.conversations[conversationId]
  const list = model.store.messages[conversationId]
  if (!view || !list) {
    return h.div
      .class("flex flex-1 items-center justify-center text-sm text-[var(--muted)]")
      .attr("role", "status")
      .children("Loading…")
  }
  const c = view.conversation
  const room =
    c.kind === "room" && c.groupId
      ? model.store.groups[c.groupId]?.rooms.find((r) => r.room.conversationId === c.id)?.room
      : undefined
  const bot = c.kind === "bot-chat" ? view.members.bots[0] : undefined
  const placeholder = bot
    ? `Ask ${bot.bot.displayName} to do something…`
    : room
      ? `Message #${room.name}`
      : `Message ${view.members.people.find((p) => !sameId(p.person.id, model.store.me?.person.id))?.person.displayName ?? ""}`.trim()
  return h.section
    .attr("aria-label", "Conversation")
    .class("flex min-h-0 min-w-0 flex-1 flex-col")
    .children(
      ConversationHeader(h, model, view),
      bot ? NeedsYouStrip(h, model, bot) : null,
      // column-reverse keeps the newest message in view as more arrive
      h.div.class("flex min-h-0 flex-1 flex-col-reverse overflow-y-auto").children(
        h.ol
          .attr("aria-label", "Messages")
          .class("pt-4 pb-2")
          .children(
            list.length === 0
              ? h.li
                  .class("px-6 py-16 text-center text-sm text-[var(--muted)]")
                  .children("No messages yet. Say hello 👋")
              : null,
            MessageList(h, model, list, {
              inThread: false,
              unread:
                model.ui.unread?.conversationId === conversationId
                  ? firstUnread(
                      // What arrives while I'm here isn't new to me: the count stays as it opened.
                      list.filter((m) => m.seq <= model.ui.unread!.until),
                      model.ui.unread.seq,
                      model.store.me?.person.id ?? null,
                    )
                  : null,
            }),
            pendingIn(model, conversationId, null).map((p) => PendingRow(h, model, p)),
          ),
      ),
      TypingLine(h, model, conversationId),
      Composer(h, model, { draftKey: conversationId, placeholder, alsoSendLabel: null }),
    )
}

export const EmptyPane = (h: H) =>
  h.div
    .class("flex flex-1 flex-col items-center justify-center gap-2 text-center text-[var(--muted)]")
    .children(Icon(h, "chat", 40), h.p.class("text-sm").children("Pick a chat, a Group or a Bot."))

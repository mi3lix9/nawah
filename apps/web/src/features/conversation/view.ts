import { findMentionTokens, MAX_BODY, type Message as ChatMessage } from "@nawah/contracts"
import { Avatar, BotBadge, Button, colorFor, Icon, IconButton, Menu, MenuItem } from "@nawah/ui"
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
import { sameId } from "../../client/live.ts"
import type { ConversationView } from "../../client/store.ts"
import { ApprovalCard, BotHeader, NeedsYouStrip, StepsChip, StepsDetails } from "../bot/view.ts"
import { GroupMenu, GroupMenuButton } from "../group/menu.ts"
import { draftTarget, mentionCandidates, mentionMembers, mentionQuery, overLimit, pendingIn } from "./update.ts"

type H = Html.H<Message>

const QUICK = ["👍", "❤️", "😂", "🎉", "👀"]
const URL_RE = /(https?:\/\/[^\s<>()]+)/g

/** Splits text into plain, link and @mention segments. Only the given spans are mentions. */
export const segments = (body: string, spans: ReadonlyArray<{ start: number; end: number }>) => {
  const out: Array<{ readonly kind: "text" | "link" | "mention"; readonly text: string }> = []
  const pushText = (text: string) => {
    let last = 0
    for (const m of text.matchAll(URL_RE)) {
      if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) })
      out.push({ kind: "link", text: m[0] })
      last = m.index + m[0].length
    }
    if (last < text.length) out.push({ kind: "text", text: text.slice(last) })
  }
  let at = 0
  for (const s of [...spans].sort((x, y) => x.start - y.start)) {
    if (s.start < at) continue
    pushText(body.slice(at, s.start))
    out.push({ kind: "mention", text: body.slice(s.start, s.end) })
    at = s.end
  }
  pushText(body.slice(at))
  return out
}

/** Text with @mentions and links. Never HTML. */
export const RichText = (h: H, body: string, mentions: ReadonlyArray<{ start: number; end: number }>) =>
  segments(body, mentions).map((s) =>
    s.kind === "link"
      ? h.a
          .attrs({ href: s.text, target: "_blank", rel: "noopener noreferrer" })
          .class("text-[var(--accent)] underline")
          .children(s.text)
      : s.kind === "mention"
        ? h.span.class("rounded bg-[var(--accent-soft)] px-0.5 font-medium text-[var(--mention)]").children(s.text)
        : s.text,
  )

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
        ? Avatar(h, { name: group.group.name, color: colorFor(group.group.name), shape: "square", size: 40 })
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
  if (c.kind === "chat") {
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
  return h.header
    .class("flex items-center gap-3 border-b border-[var(--rule)] px-4 py-3")
    .children(
      back(AppRoute.Home.href()),
      Avatar(h, { name: c.title ?? "Group chat", color: colorFor(c.title ?? "g"), size: 40 }),
      h.div
        .class("min-w-0")
        .children(
          h.h2.class("truncate text-[17px] font-semibold").children(c.title ?? "Group chat"),
          h.p
            .class("truncate text-xs text-[var(--muted)]")
            .children(view.members.people.map((p) => p.person.displayName.split(" ")[0]).join(", ")),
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

const Actions = (h: H, model: Model, m: ChatMessage, inThread: boolean, menuUp: boolean) => {
  const mine = sameId(m.authorId, model.store.me?.person.id)
  const open = model.ui.menuFor === m.id
  return h.div
    .class(
      "absolute -top-4 right-4 z-10 flex items-center rounded-full border border-[var(--rule)] bg-[var(--bg)] p-0.5 shadow-sm",
      open ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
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
            .class(menuUp ? "absolute right-0 bottom-8" : "absolute top-8 right-0")
            .children(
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

const Body = (h: H, model: Model, m: ChatMessage) => {
  if (m.deletedAt !== null) return h.p.class("text-sm text-[var(--muted)] italic").children("Message deleted")
  const e = model.ui.editing
  if (e && e.messageId === m.id) {
    return h.form
      .class("mt-1 flex flex-col gap-2")
      .on("submit", Message.SubmittedEdit(), { preventDefault: true })
      .children(
        h.textarea
          .attrs({ "aria-label": "Edit message", rows: "2" })
          .class(
            "w-full resize-none rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] p-2 text-[15px] outline-none focus:border-[var(--accent)]",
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
    return h.p.class("caret text-[15px] text-[var(--muted)]").children("Thinking")
  }
  return h.p
    .class("text-[15px] leading-relaxed break-words whitespace-pre-wrap", m.streaming && "caret")
    .children(
      RichText(h, m.body, m.mentions),
      m.editedAt !== null ? h.span.class("ml-1 text-xs text-[var(--muted)]").children("(edited)") : null,
    )
}

export const MessageRow = (
  h: H,
  model: Model,
  m: ChatMessage,
  o: { readonly grouped: boolean; readonly inThread: boolean; readonly menuUp?: boolean },
) => {
  const dir = directory(model.store)
  const who = whoOf(dir, m.authorId)
  const bot = model.store.bots.find((b) => sameId(b.bot.id, m.authorId))
  return h.li
    .key(m.id)
    .attrs({
      "aria-label": `${who.name}, ${timeLabel(m.createdAt)}`,
      "aria-current": !o.inThread && model.ui.threadRootId === m.id ? "true" : undefined,
    })
    .class(
      "group relative flex gap-3 px-4 hover:bg-[var(--surface)]",
      o.grouped ? "py-0.5" : "pt-2.5 pb-0.5",
      !o.inThread && model.ui.threadRootId === m.id && "bg-[var(--selected)]",
    )
    .children(
      h.div.class("w-9 shrink-0").children(
        o.grouped
          ? h.span
              .class("hidden pt-1 text-[10px] text-[var(--muted)] group-hover:block")
              .children(timeLabel(m.createdAt))
          : Avatar(h, {
              name: who.name,
              color: who.color,
              size: 36,
              bot: who.bot,
              dot: bot ? botDot(model.store, bot) : null,
            }),
      ),
      h.div.class("min-w-0 flex-1").children(
        o.grouped
          ? null
          : h.div
              .class("flex items-baseline gap-2")
              .children(
                h.span.class("text-[15px] font-semibold", who.bot && "text-[var(--bot)]").children(who.name),
                who.bot ? BotBadge(h) : null,
                h.time.class("text-xs text-[var(--muted)]").children(timeLabel(m.createdAt)),
              ),
        Body(h, model, m),
        Reactions(h, model, m),
        m.kind === "bot-reply" ? (o.inThread ? StepsDetails(h, model, m) : StepsChip(h, model, m)) : null,
        m.kind !== "bot-reply" && m.replyCount > 0 && !o.inThread
          ? h.button
              .attr("type", "button")
              .class(
                "mt-1 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-sm font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]",
              )
              .on("click", Message.ClickedOpenThread({ rootId: m.id }))
              .children(Icon(h, "thread", 14), `${m.replyCount} ${m.replyCount === 1 ? "reply" : "replies"}`)
          : null,
        m.alsoSentToRoom && !o.inThread
          ? h.p.class("text-xs text-[var(--muted)]").children("Replied in a thread")
          : null,
      ),
      m.deletedAt === null && m.kind !== "approval" ? Actions(h, model, m, o.inThread, o.menuUp ?? false) : null,
    )
}

export const PendingRow = (h: H, p: Pending) =>
  h.li
    .key(p.clientId)
    .class("flex gap-3 px-4 py-0.5 opacity-70")
    .children(
      h.div.class("w-9 shrink-0"),
      h.div.class("min-w-0 flex-1").children(
        h.p.class("text-[15px] whitespace-pre-wrap").children(p.body),
        p.failed
          ? h.p.class("text-xs text-[var(--danger)]").children(
              "Not sent · ",
              h.button
                .attr("type", "button")
                .class("font-semibold underline")
                .on("click", Message.ClickedRetry({ clientId: p.clientId }))
                .children("Retry"),
            )
          : h.p.class("text-xs text-[var(--muted)]").children("Sending…"),
      ),
    )

/** Day dividers and author grouping (same author, within 5 minutes, plain messages). */
export const MessageList = (
  h: H,
  model: Model,
  list: ReadonlyArray<ChatMessage>,
  o: { readonly inThread: boolean },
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
          row,
        ]
      : [row]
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
    h.form
      .class(
        "flex items-end gap-2 rounded-3xl border border-[var(--rule-strong)] bg-[var(--bg)] py-1.5 pr-1.5 pl-4 focus-within:border-[var(--accent)]",
      )
      .on("submit", Message.SubmittedDraft({ draftKey: o.draftKey }), { preventDefault: true })
      .children(
        h.div.class("relative min-w-0 flex-1 py-1.5").children(
          // The mirror draws the text with highlighted @mentions and sizes the box; the textarea sits on top.
          h.div
            .attr("aria-hidden", "true")
            .class("max-h-48 min-h-6 overflow-hidden text-[15px] leading-6 break-words whitespace-pre-wrap")
            .children(
              draft === ""
                ? h.span.class("text-[var(--muted)]").children(o.placeholder)
                : RichText(h, draft, findMentionTokens(draft)),
              "​",
            ),
          h.textarea
            .attrs({
              "aria-label": o.placeholder,
              rows: "1",
              "aria-autocomplete": "list",
              "aria-controls": candidates.length > 0 ? listId : undefined,
              "aria-expanded": candidates.length > 0 ? "true" : "false",
            })
            .class(
              "absolute inset-0 resize-none overflow-hidden bg-transparent py-1.5 text-[15px] leading-6 break-words text-transparent caret-[var(--ink)] outline-none focus-visible:outline-none",
            )
            .value(draft)
            .on("input", ({ value }) => Message.ChangedDraft({ key: o.draftKey, value }))
            .on(
              "keydown",
              (k) => {
                if (k.composing) return undefined
                if (
                  candidates.length > 0 &&
                  (k.key === "ArrowDown" || k.key === "ArrowUp" || k.key === "Tab" || (k.key === "Enter" && !k.shift))
                ) {
                  return Message.PressedComposerKey({ key: k.key, draftKey: o.draftKey })
                }
                return k.key === "Enter" && !k.shift ? Message.SubmittedDraft({ draftKey: o.draftKey }) : undefined
              },
              { preventDefault: true },
            ),
        ),
        h.button
          .attrs({ type: "submit", "aria-label": "Send", title: "Send (Enter)" })
          .class(
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-40",
          )
          .disabled(draft.trim() === "" || overLimit(draft))
          .children(Icon(h, "send", 17)),
      ),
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
            MessageList(h, model, list, { inThread: false }),
            pendingIn(model, conversationId, null).map((p) => PendingRow(h, p)),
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

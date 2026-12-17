// Select messages, Telegram-style (SPEC decision 13): what's picked, the selection bar, Delete's confirm and the
// Forward picker.
import type { Message as ChatMessage } from "@nawah/contracts"
import { canDeleteAll, homeRowTitle, orderedRooms, selectable } from "@nawah/client"
import { Button, Icon, IconButton } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model, Sheet } from "../../app/model.ts"
import { directory, type Who, whoOf } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { RoomGlyph } from "../group/header.ts"
import { WhoAvatar } from "../group/photo.ts"
import { findMessage } from "./update.ts"

type H = Html.H<Message>
type Selecting = Model["ui"]["selecting"]

/** The picked messages that are still loaded, oldest first. */
export const selectedMessages = (model: Model): Array<ChatMessage> =>
  (model.ui.selecting?.ids ?? [])
    .map((id) => findMessage(model, id))
    .filter((m) => m !== undefined)
    .sort((a, b) => a.seq - b.seq)

/** A click on a message while selecting: picks or unpicks it; nothing left ends selection. */
export const toggleSelected = (model: Model, messageId: string): Selecting => {
  const s = model.ui.selecting
  if (!s) return null
  if (s.ids.includes(messageId)) {
    const ids = s.ids.filter((id) => id !== messageId)
    return ids.length > 0 ? { ...s, ids } : null
  }
  const m = findMessage(model, messageId)
  return m && selectable(m) ? { ...s, ids: [...s.ids, messageId] } : s
}

export interface ForwardTarget {
  readonly conversationId: string
  readonly title: string
  /** A Room's Group. */
  readonly sub: string | null
  /** The other person or the Bot of a Chat; null for a Room. */
  readonly who: Who | null
  readonly icon: string | null
}

/** My Chats, then the Rooms of my Groups (a Group not loaded yet shows only its single room), as Home orders them. */
export const forwardTargets = (model: Model, query: string): Array<ForwardTarget> => {
  const dir = directory(model.store)
  const all = model.store.home.flatMap((row): Array<ForwardTarget> => {
    if (row.type === "conversation") {
      const id = row.members.bots[0]?.bot.id ?? row.members.people[0]?.person.id
      const who = id ? whoOf(dir, id) : null
      return [{ conversationId: row.conversation.id, title: homeRowTitle(row), sub: null, who, icon: null }]
    }
    const view = model.store.groups[row.group.id]
    if (view)
      return orderedRooms(view).map((r) => ({
        conversationId: r.room.conversationId,
        title: r.room.name,
        sub: row.group.name,
        who: null,
        icon: r.room.icon ?? null,
      }))
    return row.singleRoomConversationId
      ? [{ conversationId: row.singleRoomConversationId, title: row.group.name, sub: null, who: null, icon: null }]
      : []
  })
  const q = query.trim().toLowerCase()
  return q === "" ? all : all.filter((x) => `${x.title} ${x.sub ?? ""}`.toLowerCase().includes(q))
}

const action = (h: H, label: string, icon: View.Content<Message>, msg: Message, danger = false) =>
  h.button
    .attrs({ type: "button", title: label, "aria-label": label })
    .class(
      "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors hover:bg-[var(--hover)]",
      danger ? "text-[var(--danger)]" : "text-[var(--ink)]",
    )
    .on("click", msg)
    .children(icon, h.span.class("max-md:hidden").children(label))

/** The pane's header while selecting: ✕, "N selected", then Copy, Forward and Delete (only when I may). */
export const SelectBar = (h: H, model: Model, glass: boolean) => {
  const list = selectedMessages(model)
  const count = h.h2
    .attrs({ "aria-live": "polite", "data-select-count": "" })
    .class("min-w-0 flex-1 truncate text-[17px] font-semibold")
    .children(t("select.count", { count: list.length }))
  const cancel = IconButton(h, { label: t("select.cancel"), icon: "close" }).on("click", Message.ClickedCancelSelect())
  const actions = [
    action(h, t("select.copy"), Icon(h, "copy", 18), Message.ClickedCopySelected()),
    action(h, t("select.forward"), Icon(h, "send", 18), Message.ClickedForwardSelected()),
    canDeleteAll(model.store, list)
      ? action(h, t("select.delete"), Icon(h, "trash", 18), Message.ClickedDeleteSelected(), true)
      : null,
  ]
  return glass
    ? h.header
        .attrs({ "data-topbar": "", "data-select-bar": "" })
        .class("glass-top relative flex items-center gap-2")
        .children(
          h.div.class("glass-pill flex shrink-0 items-center px-1.5").children(cancel),
          h.div.class("glass-pill flex min-w-0 flex-1 items-center gap-1 ps-4 pe-1.5").children(count, actions),
        )
    : h.header
        .attr("data-select-bar", "")
        .class("flex items-center gap-1 border-b border-[var(--rule)] px-2 py-2")
        .children(cancel, count, actions)
}

/** The round check at a row's start while selecting (Telegram). */
export const CheckCircle = (h: H, on: boolean) =>
  h.span
    .attrs({ "aria-hidden": "true", "data-check": on ? "on" : "off" })
    .class(
      "absolute start-3 top-1/2 flex h-[22px] w-[22px] -translate-y-1/2 items-center justify-center rounded-full border-2 transition-colors duration-150",
      on
        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
        : "border-[var(--rule-strong)] bg-[var(--bg)]",
    )
    .children(on ? Icon(h, "check", 14) : null)

export const DeleteMessagesConfirm = (h: H, ids: ReadonlyArray<string>) =>
  h.div.class("flex flex-col gap-4 p-5").children(
    h.p.class("text-sm text-[var(--ink-2)]").children(t("select.deleteBody")),
    h.div.class("flex justify-end gap-2").children(
      Button(h, "ghost").on("click", Message.ClosedSheet()).children(t("common.cancel")),
      Button(h, "danger")
        .on("click", Message.ConfirmedDeleteMessages({ ids }))
        .children(Icon(h, "trash", 16), t("select.delete")),
    ),
  )

type ForwardSheet = Extract<Sheet, { _tag: "Forward" }>

const senderChoice = (h: H, hide: boolean, on: boolean, label: string) =>
  h.button
    .attrs({ type: "button", role: "radio", "aria-checked": on ? "true" : "false" })
    .class(
      "h-8 rounded-md px-2 text-sm font-medium transition-colors",
      on ? "bg-[var(--bg)] text-[var(--ink)] shadow-sm" : "text-[var(--muted)] hover:text-[var(--ink)]",
    )
    .on("click", Message.ToggledHideSender({ hide }))
    .children(label)

/** Forward: Show or Hide sender names, a search, and my Chats and Rooms; a pick sends and opens it. */
export const ForwardPicker = (h: H, model: Model, s: ForwardSheet) => {
  const targets = forwardTargets(model, s.query)
  return h.div.class("flex min-h-0 flex-col gap-3 p-5 pt-2").children(
    h.div
      .attrs({ role: "radiogroup", "aria-label": t("select.senderNames") })
      .class("grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-2)] p-1")
      .children(
        senderChoice(h, false, !s.hideSender, t("select.showNames")),
        senderChoice(h, true, s.hideSender, t("select.hideNames")),
      ),
    h.input
      .attrs({ type: "search", "aria-label": t("select.search"), placeholder: t("select.search"), dir: "auto" })
      .class(
        "h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]",
      )
      .value(s.query)
      .on("input", ({ value }) => Message.ChangedForwardQuery({ value })),
    targets.length === 0
      ? h.p.attr("role", "status").class("py-6 text-center text-sm text-[var(--muted)]").children(t("select.none"))
      : h.ul
          .attrs({ "aria-label": t("select.forwardTo"), "data-forward-targets": "" })
          .class("-mx-2 max-h-[min(50vh,420px)] overflow-y-auto")
          .children(
            targets.map((x) =>
              h.li.key(x.conversationId).children(
                h.button
                  .attrs({ type: "button", "data-forward-to": x.conversationId })
                  .class(
                    "flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-[var(--hover)]",
                  )
                  .on("click", Message.PickedForwardTarget({ conversationId: x.conversationId }))
                  .children(
                    x.who
                      ? WhoAvatar(h, model, x.who, { size: 40 })
                      : h.span
                          .class(
                            "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--muted)]",
                          )
                          .children(RoomGlyph(h, x.icon, 20)),
                    h.span
                      .class("flex min-w-0 flex-col")
                      .children(
                        h.span.attr("dir", "auto").class("truncate text-[15px] font-medium").children(x.title),
                        x.sub
                          ? h.span.attr("dir", "auto").class("truncate text-xs text-[var(--muted)]").children(x.sub)
                          : null,
                      ),
                  ),
              ),
            ),
          ),
  )
}

// A Room's "who's here" panel: people by role and presence, Bots with their run state, a profile card per member.
import type { BotWithStatus, GroupRole, PersonWithStatus, Presence } from "@nawah/contracts"
import { canActOn, hoistedBlocks, personById, rolesOf, sameId, shownName, statusWords } from "@nawah/client"
import { BotBadge, Button, ContextMenu, type ContextMenuItem, Icon, IconButton, StatusDot } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import {
  botDot,
  botStateWords,
  customOf,
  listShownWidth,
  openConversationId,
  presenceOf,
  roomsWidth,
} from "../../app/select.ts"
import { BotAvatar, PersonAvatar } from "../group/photo.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

export const MEMBERS_WIDTH = 240
/** The narrowest message column the docked panel may leave. */
const MIN_MAIN = 520

export type MemberRow =
  | { readonly kind: "person"; readonly p: PersonWithStatus; readonly role: GroupRole; readonly presence: Presence }
  | { readonly kind: "bot"; readonly b: BotWithStatus }

export interface MemberSection {
  readonly key: "admins" | "online" | "away" | "offline" | "bots" | `role:${string}`
  /** A hoisted role's block: its name (the other keys have their own words). */
  readonly title?: string
  readonly rows: ReadonlyArray<MemberRow>
}

/** The open conversation when it's a Room. */
export const openRoom = (model: Model) => {
  const id = openConversationId(model)
  const view = id ? model.store.conversations[id] : undefined
  return view?.conversation.kind === "room" ? view : undefined
}

/** The one member count: "4 members · 2 Bots" (people are members; Bots only when there are some). */
export const memberCount = (people: number, bots: number) =>
  bots > 0
    ? `${t("group.members", { count: people })} · ${t("group.bots", { count: bots })}`
    : t("group.members", { count: people })

/**
 * Discord's grouping by real presence: owner and admins who are here, then everyone else as Online (Do not disturb
 * included: they are at their desk), Away and Offline, then Bots. Empty sections are left out; names sort within one.
 */
export const memberSections = (model: Model, conversationId: string): ReadonlyArray<MemberSection> => {
  const view = model.store.conversations[conversationId]
  if (!view) return []
  const roles = view.conversation.groupId ? (model.store.groups[view.conversation.groupId]?.members ?? []) : []
  const roleOf = (id: string): GroupRole => roles.find((r) => sameId(r.memberId, id))?.role ?? "member"
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" })
  const people = view.members.people
    .map((p): MemberRow & { kind: "person" } => ({
      kind: "person",
      p,
      role: roleOf(p.person.id),
      presence: presenceOf(model.store, p),
    }))
    .sort((a, b) => byName(shownName(a.p.person), shownName(b.p.person)))
  // Roles shown separately get their own blocks (Discord); without any, owner and admins who are here lead.
  const groupId = view.conversation.groupId
  const hoisted = groupId
    ? hoistedBlocks(
        rolesOf(model.store, groupId),
        people
          .filter((r) => r.presence !== "offline")
          .map((r) => ({ row: r, roleIds: roles.find((m) => sameId(m.memberId, r.p.person.id))?.roleIds ?? [] })),
      ).blocks
    : []
  const lead: Array<MemberSection> =
    hoisted.length > 0
      ? hoisted.map((b) => ({
          key: `role:${b.role.id}` as const,
          title: b.role.name,
          rows: b.members.map((m) => m.row),
        }))
      : [{ key: "admins", rows: people.filter((r) => r.presence !== "offline" && r.role !== "member") }]
  const placed = new Set<MemberRow>(lead.flatMap((x) => x.rows))
  const rest = people.filter((r) => !placed.has(r))
  const sections: Array<MemberSection> = [
    ...lead,
    { key: "online", rows: rest.filter((r) => r.presence === "online" || r.presence === "dnd") },
    { key: "away", rows: rest.filter((r) => r.presence === "away") },
    { key: "offline", rows: rest.filter((r) => r.presence === "offline") },
    {
      key: "bots",
      rows: [...view.members.bots]
        .sort((a, b) => byName(a.bot.displayName, b.bot.displayName))
        .map((b) => ({ kind: "bot", b })),
    },
  ]
  return sections.filter((s) => s.rows.length > 0)
}

/** Room for the docked panel beside the messages, after the list, the rooms sidebar and the panel itself. */
export const membersFit = (model: Model) =>
  !model.mobile && model.windowWidth - listShownWidth(model) - roomsWidth(model) - MEMBERS_WIDTH >= MIN_MAIN

/**
 * Where the panel shows: docked at the inline end when it fits (and no thread holds that side), else over the page
 * while peeked. One side panel at a time: an open thread wins, so messages are never squeezed by two.
 */
export const membersShown = (model: Model): "docked" | "over" | null => {
  if (!openRoom(model)) return null
  if (membersFit(model)) return model.ui.membersOpen && model.ui.threadRootId === null ? "docked" : null
  return model.ui.membersPeek ? "over" : null
}

const sectionWord = (s: MemberSection) => s.title ?? t(`members.${s.key as "admins"}` as const)
const sectionTitle = (s: MemberSection) => `${sectionWord(s)} — ${s.rows.length.toLocaleString()}`

/** The top bar's toggle, with the head count so it says something before it's opened. */
export const MembersButton = (h: H, model: Model) => {
  const room = openRoom(model)
  if (!room) return null
  const count = room.members.people.length + room.members.bots.length
  const pressed = membersShown(model) !== null
  return h.button
    .attrs({
      type: "button",
      "aria-pressed": pressed ? "true" : "false",
      "aria-label": t("members.toggle", { count }),
      title: pressed ? t("members.hide") : t("members.show"),
      "data-members-toggle": "",
    })
    .class(
      "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)]",
      pressed && "bg-[var(--hover)] text-[var(--ink)]",
    )
    .on("click", Message.ClickedMembers())
    .children(Icon(h, "users", 18), h.span.class("tabular-nums").children(count.toLocaleString()))
}

const Row = (h: H, model: Model, row: MemberRow, over: boolean) => {
  const id = row.kind === "person" ? row.p.person.id : row.b.bot.id
  const open = model.ui.memberCard?.id === id && model.ui.memberCard.x === undefined
  const dim = row.kind === "person" ? row.presence === "offline" : botDot(model.store, row.b) === "off"
  const name = row.kind === "person" ? shownName(row.p.person) : row.b.bot.displayName
  const custom = row.kind === "person" ? customOf(model.store, row.p) : null
  const sub =
    row.kind === "bot"
      ? botStateWords(botDot(model.store, row.b), (model.store.botStatus[row.b.bot.id] ?? row.b.status).detail)
      : custom
        ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()
        : null
  const handle = row.kind === "person" ? row.p.person.handle : row.b.bot.handle
  const chat = messageOf(model, row)
  const groupId = openRoom(model)?.conversation.groupId
  const items = (
    [
      { value: "profile", label: t("members.profile"), icon: "user" },
      chat ? { value: "message", label: t("members.message"), icon: "chat" } : null,
      { value: "mention", label: t("members.mention"), icon: "compose" },
      { value: "copy", label: t("members.copyHandle"), icon: "copy", separated: true },
      groupId && canRemoveMember(model, groupId, id)
        ? { value: "remove", label: t("members.remove"), icon: "logout", danger: true, separated: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  const key = `member:${id}`
  // Right click or a long press, like Discord's member list.
  return ContextMenu(h, {
    key,
    label: t("members.actions"),
    open: model.ui.rowMenu === key,
    items,
    onOpen: Message.OpenedRowMenu({ id: key }),
    onClose: Message.ClosedRowMenu(),
    onPick: (v) =>
      v === "profile"
        ? Message.ClickedProfile({ memberId: id })
        : v === "message"
          ? (chat ?? undefined)
          : v === "mention"
            ? Message.ClickedMentionMember({ handle })
            : v === "copy"
              ? Message.ClickedCopy({ text: `@${handle}` })
              : v === "remove"
                ? Message.ClickedRemoveMember({ memberId: id })
                : undefined,
    view: (m, popup) =>
      h.li.class("relative").children(
        m.contextTrigger(h.div.attr("tabindex", "-1").class("outline-none")).children(
          h.button
            .attrs({
              type: "button",
              "aria-expanded": open ? "true" : "false",
              "data-member": id,
              "data-dim": dim ? "true" : undefined,
            })
            .class(
              "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-start transition hover:bg-[var(--hover)]",
              open && "bg-[var(--hover)]",
              dim && "opacity-50 hover:opacity-100",
            )
            .on("click", ({ y }) => (open ? Message.ClosedMemberCard() : Message.ClickedMember({ memberId: id, y })))
            .children(
              row.kind === "person"
                ? PersonAvatar(h, model, row.p.person, { size: 32, dot: row.presence })
                : BotAvatar(h, model, row.b.bot, { size: 32, dot: botDot(model.store, row.b) }),
              h.span
                .class("min-w-0 flex-1")
                .children(
                  h.span
                    .class("flex min-w-0 items-center gap-1.5")
                    .children(
                      h.span.attr("dir", "auto").class("truncate text-sm font-medium").children(name),
                      row.kind === "bot" ? BotBadge(h) : null,
                    ),
                  sub
                    ? h.span.attr("dir", "auto").class("block truncate text-xs text-[var(--muted)]").children(sub)
                    : null,
                ),
            ),
        ),
        popup,
        open ? Card(h, model, row, over) : null,
      ),
  })
}

/** RemoveMembers, and their top role below mine; never the owner or me (server: GroupService). */
export const canRemoveMember = (model: Model, groupId: string, memberId: string) =>
  canActOn(model.store, groupId, memberId, "RemoveMembers")

/** "Message": a chat with a person who isn't me, or with a Bot I own; null otherwise. */
const messageOf = (model: Model, row: MemberRow) => {
  const me = model.store.me?.person.id
  if (row.kind === "person")
    return sameId(row.p.person.id, me) ? null : Message.ClickedOpenChat({ personId: row.p.person.id })
  return sameId(row.b.bot.ownerId, me) ? Message.ClickedOpenBotChat({ botId: row.b.bot.id }) : null
}

/**
 * Name, @handle, presence and status, and Message; beside the panel when docked, under the row when over the page,
 * at the click when opened from a message's sender.
 */
const Card = (h: H, model: Model, row: MemberRow, over: boolean) => {
  const at = model.ui.memberCard
  const hover = at?.x !== undefined
  const name = row.kind === "person" ? shownName(row.p.person) : row.b.bot.displayName
  const person = row.kind === "person" ? row.p : null
  const bot = row.kind === "bot" ? row.b : null
  const custom = person ? customOf(model.store, person) : null
  const dot = person ? presenceOf(model.store, person) : botDot(model.store, bot!)
  const message = messageOf(model, row)
  return (
    h.div
      .attrs({ role: "dialog", "aria-label": name, "data-sender-card": hover ? "" : undefined })
      .class(
        "enter-rise z-40 w-72 rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-4 text-[var(--ink)] shadow-[var(--shadow)]",
        over ? "mt-1" : "fixed",
      )
      // Docked: beside the panel at the row's height, kept on screen (the list scrolls, so it can't be absolute).
      .style(
        over
          ? {}
          : hover
            ? {
                top: `clamp(12px, ${at!.y + 12}px, calc(100dvh - 340px))`,
                left: `clamp(12px, ${at!.x! - 144}px, calc(100vw - 300px))`,
              }
            : {
                top: `clamp(12px, ${(at?.y ?? 0) - 40}px, calc(100dvh - 340px))`,
                insetInlineEnd: `${MEMBERS_WIDTH + 12}px`,
              },
      )
      .on("pointerenter", hover ? Message.EnteredSenderCard() : Message.Ignored())
      .on("pointerleave", hover ? Message.LeftSender() : Message.Ignored())
      .children(
        // Photo and name open the full profile.
        h.button
          .attrs({ type: "button", "aria-label": t("members.profileOf", { name }) })
          .class(
            "-m-1 flex w-[calc(100%+8px)] items-center gap-3 rounded-lg p-1 text-start transition hover:bg-[var(--hover)]",
          )
          .on("click", Message.ClickedProfile({ memberId: row.kind === "person" ? row.p.person.id : row.b.bot.id }))
          .children(
            person
              ? PersonAvatar(h, model, person.person, { size: 56, dot })
              : BotAvatar(h, model, bot!.bot, { size: 56, dot }),
            h.div.class("min-w-0").children(
              h.p
                .class("flex min-w-0 items-center gap-1.5")
                .children(
                  h.span.attr("dir", "auto").class("truncate text-base font-semibold").children(name),
                  bot ? BotBadge(h) : null,
                ),
              h.p
                .attr("dir", "ltr")
                .class("truncate text-sm text-[var(--muted)]")
                .children(`@${person?.person.handle ?? bot!.bot.handle}`),
            ),
          ),
        h.div.class("mt-3 space-y-1.5 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm").children(
          h.p
            .class("flex items-center gap-2")
            .children(
              StatusDot(h, dot, 8),
              person
                ? statusWords(model.store, person, Date.now())
                : botStateWords(dot, (model.store.botStatus[bot!.bot.id] ?? bot!.status).detail),
            ),
          custom
            ? h.p
                .attr("dir", "auto")
                .class("truncate")
                .children(`${custom.emoji ?? ""} ${custom.text ?? ""}`.trim())
            : null,
          row.kind === "person" && row.role !== "member"
            ? h.p.class("text-[var(--muted)]").children(t(`role.${row.role}`))
            : null,
        ),
        message ? Button(h, "primary").class("mt-3 w-full").on("click", message).children(t("members.message")) : null,
      )
  )
}

/** The panel itself; null when it isn't shown. */
export const MembersPanel = (h: H, model: Model) => {
  const shown = membersShown(model)
  const room = openRoom(model)
  if (!shown || !room) return null
  const over = shown === "over"
  const sections = memberSections(model, room.conversation.id)
  return [
    over || (model.ui.memberCard && model.ui.memberCard.x === undefined)
      ? h.div
          .attr("data-members-scrim", "")
          .class("fixed inset-0 z-30", over && "bg-black/30")
          .on("click", over && !model.ui.memberCard ? Message.ClickedMembers() : Message.ClosedMemberCard())
      : null,
    h.aside
      // Not a `data-pane`: phones show one pane at a time, and this one sits over it.
      .attrs({ "aria-label": t("members.title"), "data-members-panel": shown })
      .class(
        "flex min-h-0 shrink-0 flex-col border-s border-[var(--rule)] bg-[var(--surface)]",
        over ? "enter-end fixed inset-y-0 end-0 z-40 w-[min(320px,88vw)] shadow-[var(--shadow)]" : "relative z-30",
      )
      .style(over ? {} : { width: `${MEMBERS_WIDTH}px` })
      .children(
        h.header
          .class("flex h-[65px] shrink-0 items-center justify-between gap-2 border-b border-[var(--rule)] ps-4 pe-2")
          .children(
            h.h2.class("text-sm font-semibold").children(t("members.title")),
            IconButton(h, { label: t("members.hide"), icon: "close", size: 18 }).on("click", Message.ClickedMembers()),
          ),
        h.div
          .class("min-h-0 flex-1 overflow-y-auto px-2 pb-4")
          .children(
            sections.map((s) =>
              h.section
                .attr("aria-label", sectionWord(s))
                .children(
                  h.h3
                    .class("px-2 pt-4 pb-1 text-[11px] font-semibold tracking-wide text-[var(--muted)] uppercase")
                    .children(sectionTitle(s)),
                  h.ul.children(s.rows.map((r) => Row(h, model, r, over))),
                ),
            ),
          ),
      ),
  ]
}

/** A member of the open Room (or any loaded conversation) by id, as a panel row; the role is the open Room's Group's. */
export const memberRow = (model: Model, id: string): MemberRow | null => {
  const room = openRoom(model)
  const groupId = room?.conversation.groupId
  const roles = groupId ? (model.store.groups[groupId]?.members ?? []) : []
  const views = [...(room ? [room] : []), ...Object.values(model.store.conversations)]
  for (const view of views) {
    const p = view.members.people.find((m) => sameId(m.person.id, id))
    if (p) {
      const role = roles.find((r) => sameId(r.memberId, id))?.role ?? "member"
      return { kind: "person", p, role, presence: presenceOf(model.store, p) }
    }
    const b = view.members.bots.find((m) => sameId(m.bot.id, id))
    if (b) return { kind: "bot", b }
  }
  const b = model.store.bots.find((m) => sameId(m.bot.id, id))
  if (b) return { kind: "bot", b }
  // Someone from my Contacts or Blocked people, with no conversation loaded.
  const p = personById(model.store, id)
  return p ? { kind: "person", p, role: "member", presence: presenceOf(model.store, p) } : null
}

/** A Room message sender's card, shown while the pointer rests on their photo or name. */
export const SenderCard = (h: H, model: Model) => {
  const at = model.ui.memberCard
  if (at?.x === undefined) return null
  const row = memberRow(model, at.id)
  return row ? Card(h, model, row, false) : null
}

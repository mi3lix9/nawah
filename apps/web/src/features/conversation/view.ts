import { BotChatRunner, RequestNotice, RunnerSetupNotice } from "../bot/access.ts"
import { RUNNER_SETUP_REF } from "@nawah/client"
import { type Message as ChatMessage, type ReplyTo } from "@nawah/contracts"
import {
  BotBadge,
  Button,
  ContextMenu,
  frosted,
  type ContextMenuItem,
  Icon,
  IconButton,
  type IconName,
  type MenuParts,
} from "@nawah/ui"
import { nameColor } from "@nawah/ui/theme"
import { Mount, type View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model, Pending } from "../../app/model.ts"
import { AppRoute, groupHref } from "../../app/route.ts"
import {
  approvalClosed,
  deletedGone,
  botDot,
  customOf,
  dayLabel,
  directory,
  presenceOf,
  presenceWords,
  sameDay,
  timeLabel,
  type MentionCandidate,
  type Who,
  whoOf,
} from "../../app/select.ts"
import {
  EMOJI_CATEGORIES,
  type Emoji,
  type Format,
  firstUnread,
  readByLabel,
  receiptWords,
  latestReadFaces,
  messageReceipt,
  messageText,
  newMessagesLabel,
  parseMarkdown,
  pendingSummary,
  type ReceiptState,
  sameId,
  searchEmoji,
  tClient,
  tooLongWords,
  selectable,
  can,
  canIn,
  groupMentionHandles,
  rolesOf,
  groupMentionNames,
  type Store,
  QUICK_REACTIONS,
  reactedWith,
} from "@nawah/client"
import type { ConversationView } from "@nawah/client"
import { blockedPartner, contactIds, isFromBlocked, shownName, statusWords } from "@nawah/client"
import { ApprovalCard, NeedsYouStrip, StepsDetails, WorkingRow } from "../bot/view.ts"
import { PageCard } from "../bot/page.ts"
import { GroupTitle, RoomGlyph } from "../group/header.ts"
import { ThreadsControl } from "../thread/threads.ts"
import { PersonAvatar, WhoAvatar } from "../group/photo.ts"
import { type EditorEvent, LiveEditor } from "./editor.ts"
import { MembersButton } from "./members.ts"
import { SearchField } from "./search.ts"
import { activeSelection, CheckCircle, SelectBar } from "./select.ts"
import { BackPill, ChatTitle, OpenListButton, RoomCrumbs, ThreadCrumb, TopBar } from "./topbar.ts"
import { BotChatHeader } from "../bot/chat.ts"
import { Swipe } from "../../platform/swipe.ts"
import { Markdown, mentionedHandles } from "./markdown.ts"
import { GroupMentionOptions, groupMentionRows } from "../group/roles.ts"
import {
  draftTarget,
  findMessage,
  mentionCandidates,
  mentionGuests,
  mentionMembers,
  mentionQuery,
  overLimit,
  pendingIn,
  threadKey,
} from "./update.ts"
import { t } from "../../i18n.ts"
import { CIcon } from "../content/icons.ts"
import { AttachPanel, RecordingStrip } from "../content/sheet.ts"
import { ContentBlock, isAlbum } from "../content/view.ts"

type H = Html.H<Message>

const QUICK = QUICK_REACTIONS
const ConversationHeader = (h: H, model: Model, view: ConversationView) => {
  const c = view.conversation
  // Search is one control, or the field and its results.
  const search = [SearchField(h, model)].flat()
  // A Bot chat's header: the same capsules, with the Bot and its state.
  if (c.kind === "bot-chat") return BotChatHeader(h, model, view.conversation.id, [BackPill(h, AppRoute.Home.href())])
  if (c.kind === "room") {
    const group = c.groupId ? model.store.groups[c.groupId] : undefined
    const room = group?.rooms.find((r) => r.room.conversationId === c.id)?.room
    const single = group?.rooms.length === 1
    // No strip: a title capsule and an actions capsule float over the wallpaper (Telegram macOS).
    return TopBar(
      h,
      [BackPill(h, single || !group ? AppRoute.Home.href() : groupHref(group.group.id))],
      // A one-room Group has no rooms sidebar, so its name here opens Group settings.
      single && group
        ? [
            GroupTitle(
              h,
              model,
              group,
              t("group.members", { count: view.members.people.length }),
              ThreadCrumb(h, model),
            ),
          ]
        : [
            // The room's title opens its settings (admins) or the Group's (members), Telegram-style.
            h.button
              .attrs({ type: "button", title: t("roomSettings") })
              .class(
                "-my-1 -ms-1 flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 ps-1 text-start hover:bg-[var(--hover)] max-md:gap-2",
              )
              .on(
                "click",
                room && group && can(group.myPermissions, "ManageRooms")
                  ? Message.ClickedRoomSettings({ roomId: room.id })
                  : Message.ClickedGroupSettings({ groupId: group?.group.id ?? "" }),
              )
              .disabled(!group)
              .children(
                h.span
                  .class(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--muted)]",
                  )
                  .children(RoomGlyph(h, room?.icon ?? null, 20)),
                h.span
                  .class("min-w-0")
                  .children(
                    RoomCrumbs(h, room?.name ?? t("room")),
                    h.span
                      .attr("dir", "auto")
                      .class("block truncate text-xs text-[var(--muted)]")
                      .children([group?.group.name, room?.topic].filter(Boolean).join(" · ")),
                  ),
              ),
          ],
      // Top bar controls, in order: Threads, Members, more, then Search.
      [ThreadsControl(h, model, c.id, room?.name ?? null), MembersButton(h, model), ...search],
    )
  }
  const other = view.members.people.find((p) => !sameId(p.person.id, model.store.me?.person.id))
  const presence = other ? presenceOf(model.store, other) : "offline"
  const custom = other ? customOf(model.store, other) : null
  return TopBar(
    h,
    [BackPill(h, AppRoute.Home.href())],
    [
      ChatTitle(h, {
        avatar: other ? PersonAvatar(h, model, other.person, { size: 40, dot: presence }) : null,
        name: other ? shownName(other.person) : t("home.chat"),
        sub: [
          other ? statusWords(model.store, other, Date.now()) : presenceWords(presence),
          custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
        ]
          .filter(Boolean)
          .join(" · "),
        label: t("profile.title"),
        onClick: other ? Message.ClickedProfile({ memberId: other.person.id }) : Message.Ignored(),
      }),
    ],
    [ThreadsControl(h, model, c.id, null), ...search],
  )
}

/** The Group names a room's message may mention (none in a Chat), for `parseMarkdown`. */
const bodyNames = (store: Store, m: { readonly conversationId: string }): ReadonlyArray<string> => {
  const groupId = store.conversations[m.conversationId]?.conversation.groupId
  return groupId ? groupMentionNames(rolesOf(store, groupId)) : []
}

/** Handles to highlight: people and Bots the server resolved, then @everyone, @room and the Group's roles. */
const bodyMentions = (model: Model, m: ChatMessage): ReadonlySet<string> => {
  const people = mentionedHandles(m.body, m.mentions)
  const groupId = model.store.conversations[m.conversationId]?.conversation.groupId
  if (!groupId || !m.body.includes("@")) return people
  return new Set([...people, ...groupMentionHandles(m.body, rolesOf(model.store, groupId))])
}

/** Inside the bubble, Telegram-style: pills tinted from the bubble's own ink, mine outlined. */
const Reactions = (h: H, model: Model, m: ChatMessage) =>
  m.reactions.length === 0
    ? null
    : h.div.class("flex flex-wrap gap-1.5 py-0.5").children(
        m.reactions.map((r) => {
          const mine = r.memberIds.some((id) => sameId(id, model.store.me?.person.id))
          return (
            h.button
              .attrs({
                type: "button",
                "aria-pressed": mine ? "true" : "false",
                "aria-label": `${r.emoji} ${r.memberIds.length}`,
              })
              .class(
                "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-sm",
                mine
                  ? "bg-[color-mix(in_srgb,currentColor_22%,transparent)] ring-1 ring-current"
                  : "bg-[color-mix(in_srgb,currentColor_10%,transparent)] hover:bg-[color-mix(in_srgb,currentColor_16%,transparent)]",
              )
              // Without React a pill only shows who reacted.
              .disabled(!canIn(model.store, m.conversationId, "React"))
              .on("click", Message.ClickedReact({ messageId: m.id, emoji: r.emoji, on: !mine }))
              .children(r.emoji, h.span.class("tabular-nums").children(String(r.memberIds.length)))
          )
        }),
      )

/** Receipt glyphs: one check (sent), two (delivered, read), a clock (not sent yet). */
const GLYPHS = {
  sent: ["M5 12.5l4 4L19 6.5"],
  delivered: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  read: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  pending: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
} as const
const RECEIPT_WORDS = {
  sent: "receipt.sent",
  delivered: "receipt.delivered",
  read: "receipt.read",
  pending: "receipt.sending",
} as const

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
    readonly edited?: boolean
    /** Others' bubbles: time only, no checks box. */
    readonly receipt?: boolean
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
                ? faces.more
                  ? tClient("receipt.readByNamesMore", { names: names.join(", "), more: faces.more })
                  : tClient("receipt.readByNames", { names: names.join(", ") })
                : undefined,
            })
            .class("flex h-4 w-12 items-center justify-end")
            .children(
              faces
                ? [
                    ...faces.memberIds.map((id) => {
                      const w = whoOf(dir, id)
                      return h.span
                        .class("-ms-1.5 rounded-full ring-1 ring-[var(--bubble-me)] first:ms-0")
                        .children(WhoAvatar(h, model, w, { size: 14 }))
                    }),
                    faces.more > 0 ? h.span.class("ms-0.5 text-[10px] opacity-80").children(`+${faces.more}`) : null,
                  ]
                : null,
            )
        : null,
      o.edited ? h.span.class("opacity-70").children(t("message.edited")) : null,
      o.time ? h.time.class("opacity-75").children(o.time) : null,
      o.receipt === false
        ? null
        : h.span
            .attrs({
              "data-receipt": o.state ?? "none",
              role: o.state ? "img" : undefined,
              "aria-label": o.state ? tClient(RECEIPT_WORDS[o.state]) : undefined,
            })
            .class(
              "inline-flex h-4 w-4 items-center justify-center",
              o.state === "read" ? "text-[var(--bubble-me-read)]" : "opacity-60",
            )
            .children(o.state ? Glyph(h, o.state) : null),
    )
}

/** The menu's first item for my message: who has it. A chat says when; a room, how many read. */
const ReadBy = (h: H, model: Model, m: ChatMessage, mm: MenuParts) => {
  const rb = model.ui.readBy?.messageId === m.id ? model.ui.readBy : null
  const list = rb?.list ?? null
  const dir = directory(model.store)
  const label = readByLabel(model.store, m, list)
  return h.div
    .attr("data-read-by", "")
    .class("border-b border-[var(--rule)] pb-1")
    .children(
      mm
        .item({
          element: h.div
            .attrs({ "aria-expanded": rb?.open ? "true" : "false", title: tClient("receipt.readBy") })
            .class(
              "flex w-full cursor-default items-center gap-2 rounded-md px-2 py-2 text-start outline-none data-[highlighted]:bg-[var(--hover)]",
            ),
          value: "readBy",
          closeOnClick: false,
        })
        .children(
          Glyph(h, "read"),
          h.span.class("flex-1").children(label),
          h.span.class("rtl:-scale-x-100").children(Icon(h, rb?.open ? "chevronDown" : "chevronRight", 14)),
        ),
      rb?.open
        ? h.div
            .attrs({ role: "group", "aria-label": tClient("receipt.readBy") })
            .class("max-h-56 overflow-y-auto")
            .children(
              list === null
                ? h.p.attr("role", "status").class("px-3 py-2 text-[var(--muted)]").children(tClient("common.loading"))
                : list.map((r) => {
                    const w = whoOf(dir, r.memberId)
                    return h.div
                      .key(r.memberId)
                      .attr("role", "presentation")
                      .class("flex items-center gap-2 px-3 py-1.5")
                      .children(
                        WhoAvatar(h, model, w, { size: 24 }),
                        h.span.class("min-w-0 flex-1 truncate").children(w.name),
                        h.span.class("text-xs text-[var(--muted)] tabular-nums").children(receiptWords(r)),
                      )
                  }),
            )
        : null,
    )
}

/** The bubble's footer under a divider: "8 replies · title ›" opens the thread. */
const Replies = (h: H, m: ChatMessage, mine: boolean) =>
  h.button
    .attr("type", "button")
    .class(
      "-mx-3 -mb-1.5 mt-0.5 flex min-w-48 items-center gap-2 rounded-b-xl border-t border-[color-mix(in_srgb,currentColor_15%,transparent)] px-3 py-2 text-sm font-medium hover:bg-[color-mix(in_srgb,currentColor_8%,transparent)]",
    )
    .on("click", Message.ClickedOpenThread({ rootId: m.id }))
    .children(
      // The words in the bubble's ink (readable in dark on any theme), the accent on the icon only.
      h.span.class(!mine && "text-[var(--accent)]").children(Icon(h, "thread", 16)),
      t("replies.count", { count: m.replyCount }),
      m.threadTitle
        ? h.span
            .attr("dir", "auto")
            .class("max-w-64 min-w-0 truncate font-normal opacity-75", !mine && "text-[var(--ink-2)]")
            .children(`· ${m.threadTitle}`)
        : null,
      h.span.class("ms-auto rtl:-scale-x-100").children(Icon(h, "chevronRight", 16)),
    )

/** The composer a reply to `m` goes in: its thread's when shown in a thread pane, else the main one. */
const replyKey = (m: ChatMessage, inThread: boolean) =>
  inThread ? threadKey(m.threadRootId ?? m.id) : (m.conversationId as string)

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim()

/** A page's title even if the server's excerpt is its HTML. */
const quoteText = (model: Model, q: ReplyTo) => {
  const m = findMessage(model, q.id)
  return m?.kind === "bot-html" ? messageText(m) : q.excerpt
}

/** The quoted message above a reply's body; it shows the original in `pane` when clicked. */
const Quote = (h: H, model: Model, q: ReplyTo, pane: "main" | "thread") =>
  h.button
    .attrs({
      type: "button",
      "aria-label": t("showMessageFrom", { name: whoOf(directory(model.store), q.authorId).name }),
    })
    .class(
      "relative before:absolute before:inset-y-1 before:start-1 before:w-[3px] before:rounded-full before:bg-current flex w-full min-w-0 flex-col rounded-md bg-[color-mix(in_srgb,currentColor_10%,transparent)] ps-3 pe-2 py-1 text-start text-[13px] leading-snug hover:bg-[color-mix(in_srgb,currentColor_16%,transparent)]",
    )
    .on("click", Message.ClickedQuote({ messageId: q.id, pane }))
    .children(
      h.span
        .attr("dir", "auto")
        .class("truncate font-semibold")
        .children(whoOf(directory(model.store), q.authorId).name),
      q.deleted
        ? h.span.class("italic opacity-75").children(tClient("message.deleted"))
        : h.span
            .attr("dir", "auto")
            .class("truncate opacity-80")
            .children(oneLine(quoteText(model, q))),
    )

/** On a thread reply also sent to the room: its thread's root, stacked like a deck; it opens the thread. */
const ThreadQuote = (h: H, model: Model, rootId: string) => {
  const root = findMessage(model, rootId)
  const who = root ? whoOf(directory(model.store), root.authorId).name : null
  return h.button
    .attrs({ type: "button", "data-thread-quote": "" })
    .class(
      "relative mb-2 flex w-full min-w-0 flex-col rounded-md border-s-[3px] border-[var(--bot)] bg-[color-mix(in_srgb,var(--bot)_16%,transparent)] px-2 py-1 text-start text-[13px] leading-snug hover:bg-[color-mix(in_srgb,var(--bot)_24%,transparent)]",
      // Two edges under the card: a thread is many messages, a plain reply quote is one.
      "after:absolute after:inset-x-1.5 after:-bottom-1 after:h-1 after:rounded-b-md after:bg-[color-mix(in_srgb,var(--bot)_12%,transparent)]",
    )
    .on("click", Message.ClickedOpenThread({ rootId }))
    .children(
      h.span.class("flex min-w-0 items-center gap-1.5 font-semibold").children(
        Icon(h, "thread", 14),
        h.span
          .attr("dir", "auto")
          .class("truncate")
          .children(who ? `${t("message.thread")} · ${who}` : t("message.thread")),
        h.span
          .class("ms-auto flex shrink-0 items-center gap-1 text-xs font-medium opacity-80")
          .children(
            root && root.replyCount > 0 ? t("replies.count", { count: root.replyCount }) : null,
            h.span.class("rtl:-scale-x-100").children(Icon(h, "chevronRight", 14)),
          ),
      ),
      root
        ? root.deletedAt !== null
          ? h.span.class("italic opacity-75").children(tClient("message.deleted"))
          : h.span
              .attr("dir", "auto")
              .class("truncate opacity-80")
              .children(root.threadTitle ?? oneLine(messageText(root)))
        : null,
    )
}

/**
 * The message's menu (Telegram's): quick reactions in a capsule above, then who read it and the actions. Right click or a long
 * press on the message opens it at the pointer.
 */
const MessageMenu = (
  h: H,
  model: Model,
  m: ChatMessage,
  o: { readonly inThread: boolean; readonly mine: boolean },
  view: (mm: MenuParts, popup: View.Content<Message>) => View.Content<Message>,
) => {
  const pane = o.inThread ? "thread" : "main"
  const open = model.ui.menuFor === m.id && model.ui.menuPane === pane
  const readBy = open && !o.inThread && messageReceipt(model.store, m.conversationId, m) !== null
  const pickerKey = `react:${m.id}`
  const picking = open && model.ui.emoji?.key === pickerKey
  // Room permissions: deleting others' messages, reacting, starting a Thread, replying.
  const mod = canIn(model.store, m.conversationId, "ManageMessages")
  const reactOk = canIn(model.store, m.conversationId, "React")
  const threadOk = canIn(model.store, m.conversationId, m.replyCount > 0 ? "SendInThreads" : "CreateThreads")
  const replyOk = canIn(model.store, m.conversationId, o.inThread ? "SendInThreads" : "SendMessages")
  const items = (
    [
      replyOk ? { value: "reply", label: t("body.reply"), icon: "reply" } : null,
      o.inThread || !threadOk ? null : { value: "thread", label: t("body.replyInThread"), icon: "thread" },
      m.body !== "" ? { value: "copy", label: t("ctx.copyText"), icon: "copy" } : null,
      selectable(m) ? { value: "forward", label: t("select.forward"), icon: "send" } : null,
      selectable(m) ? { value: "select", label: t("select.select"), icon: "check" } : null,
      o.mine && m.kind === "text" ? { value: "edit", label: t("body.edit"), icon: "edit" } : null,
      o.mine || mod ? { value: "delete", label: t("body.delete"), icon: "trash", danger: true, separated: true } : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  return ContextMenu(h, {
    key: `msg-${pane}-${m.id}`,
    label: t("body.actions"),
    open,
    items: picking ? [] : items,
    headerItems: picking
      ? []
      : [
          ...(reactOk
            ? [
                ...QUICK.map((e) => ({ value: `react:${e}`, label: t("body.react", { emoji: e }) })),
                { value: "moreReactions", label: t("moreReactions") },
              ]
            : []),
          ...(readBy ? [{ value: "readBy", label: tClient("receipt.readBy") }] : []),
        ],
    onOpen: Message.OpenedMessageMenu({ messageId: m.id, pane }),
    onClose: Message.ClosedMessageMenu(),
    onPick: (v) => {
      if (v.startsWith("react:")) return Message.ClickedReact({ messageId: m.id, emoji: v.slice(6), on: true })
      switch (v) {
        case "readBy":
          return Message.ToggledReadBy()
        case "moreReactions":
          return Message.ToggledEmoji({ key: pickerKey })
        case "reply":
          return Message.ClickedReply({ draftKey: replyKey(m, o.inThread), messageId: m.id })
        case "thread":
          return Message.ClickedOpenThread({ rootId: m.id })
        case "copy":
          return Message.ClickedCopy({ text: m.body })
        case "forward":
          return Message.ClickedForward({ messageIds: [m.id] })
        case "select":
          return Message.ClickedSelect({ messageId: m.id, pane })
        case "edit":
          return Message.ClickedEdit({ messageId: m.id })
        case "delete":
          return Message.ClickedDelete({ messageId: m.id })
        default:
          return undefined
      }
    },
    header: (mm) => (readBy ? ReadBy(h, model, m, mm) : null),
    // Telegram: the reactions float in their own capsule over the menu; ⌄ opens every emoji in its place.
    above: (mm) =>
      !reactOk
        ? null
        : picking
          ? h.div
              .attrs({ role: "group", "aria-label": t("moreReactions") })
              .class("flex h-80 w-[min(calc(100vw-16px),360px)] flex-col overflow-hidden rounded-2xl", frosted)
              .children(
                EmojiPicker(h, model, (char) => Message.ClickedReact({ messageId: m.id, emoji: char, on: true })),
              )
          : h.div.class("flex items-center gap-0.5 rounded-full p-1", frosted).children(
              QUICK.map((e) =>
                mm
                  .item({
                    element: h.div
                      .attr("aria-label", t("body.react", { emoji: e }))
                      .class(
                        "flex h-10 w-10 cursor-default items-center justify-center rounded-full text-2xl outline-none transition-transform duration-100 data-[highlighted]:scale-110 data-[highlighted]:bg-[var(--hover)]",
                      ),
                    value: `react:${e}`,
                  })
                  .children(e),
              ),
              mm
                .item({
                  element: h.div
                    .attrs({ "aria-label": t("moreReactions"), title: t("moreReactions") })
                    .class(
                      "ms-0.5 flex h-8 w-8 cursor-default items-center justify-center rounded-full bg-[var(--hover)] text-[var(--ink-2)] outline-none data-[highlighted]:bg-[var(--selected)]",
                    ),
                  value: "moreReactions",
                  closeOnClick: false,
                })
                .children(Icon(h, "chevronDown", 18)),
            ),
    view,
  })
}

/** Says how far over the limit `text` is, or nothing. */
const TooLong = (h: H, text: string) =>
  overLimit(text)
    ? h.p.attr("role", "alert").class("px-1 text-sm text-[var(--danger)]").children(tooLongWords(text))
    : null

/** Whether Body draws a text bubble, which then holds the reactions and the replies footer. */
const inBubble = (model: Model, m: ChatMessage) =>
  m.deletedAt === null &&
  model.ui.editing?.messageId !== m.id &&
  !(m.kind === "approval" && m.ref) &&
  m.kind !== "bot-html" &&
  !(m.kind === "bot-reply" && m.body === "" && m.streaming)

const Body = (
  h: H,
  model: Model,
  m: ChatMessage,
  mine: boolean,
  tail: boolean,
  inThread: boolean,
  meta: ReturnType<typeof Meta> | null,
  name: ReturnType<typeof SenderLine> | null = null,
) => {
  if (m.deletedAt !== null)
    return h.p
      .class("rounded-xl border border-[var(--rule)] px-3 py-1.5 text-sm text-[var(--muted)] italic")
      .children(tClient("message.deleted"))
  const e = model.ui.editing
  if (e && e.messageId === m.id) {
    return h.form
      .class("mt-1 flex flex-col gap-2")
      .on("submit", Message.SubmittedEdit(), { preventDefault: true })
      .children(
        h.textarea
          .attrs({ "aria-label": t("composer.edit"), rows: "2", dir: "auto" })
          .class(
            "w-full min-w-72 resize-none rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] p-2 text-[15px] outline-none focus:border-[var(--accent)]",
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
            Button(h, "primary")
              .attr("type", "submit")
              .class("h-8")
              .disabled(overLimit(e.body))
              .children(t("common.save")),
            Button(h, "ghost").class("h-8").on("click", Message.CancelledEdit()).children(t("common.cancel")),
          ),
      )
  }
  if (m.kind === "approval" && m.ref) return ApprovalCard(h, model, m)
  if (m.kind === "bot-html") return PageCard(h, model, m)
  if (m.kind === "bot-reply" && m.body === "" && m.streaming) return WorkingRow(h, model, m)
  const reactions = Reactions(h, model, m)
  // The time sits on the text's last line when it fits, else under it (flex-wrap); with reactions, beside them.
  const row = h.div.attr("data-meta-row", "").class("flex flex-wrap items-end gap-x-2 gap-y-0.5")
  // Message text is the one thing in a chat you can select (with a mouse; touch long-presses for the menu).
  const text =
    m.body === "" && m.content
      ? null
      : h.div
          .class("flex max-w-full min-w-0 flex-col gap-1.5 [@media(pointer:fine)]:select-text")
          .children(Markdown(h, parseMarkdown(m.body, bodyNames(model.store, m)), bodyMentions(model, m)))
  // An album without a caption carries its time on the picture (Telegram).
  const onPicture = isAlbum(m.content) && m.body === "" && !reactions
  const content = m.content ? ContentBlock(h, model, m, mine, onPicture ? meta : null) : null
  return Bubble(h, mine, tail)
    .class(m.streaming && "caret")
    .children(
      name,
      m.forwardedFrom ? ForwardedFrom(h, whoOf(directory(model.store), m.forwardedFrom)) : null,
      m.alsoSentToRoom && m.threadRootId && !inThread ? ThreadQuote(h, model, m.threadRootId) : null,
      m.replyTo ? Quote(h, model, m.replyTo, inThread ? "thread" : "main") : null,
      content,
      onPicture
        ? null
        : reactions
          ? [text, row.children(reactions, meta?.class("ms-auto"))]
          : row.children(text, meta?.class("ms-auto")),
      m.kind !== "bot-reply" && m.replyCount > 0 && !inThread ? Replies(h, m, mine) : null,
    )
}

/** The first line inside the first bubble of a run in a Room: the sender in their own color, and a role tag. */
const SenderLine = (h: H, model: Model, m: ChatMessage, who: Who) => {
  const conv = model.store.conversations[m.conversationId]?.conversation
  const groupId = conv?.groupId
  const role = groupId
    ? model.store.groups[groupId]?.members.find((r) => sameId(r.memberId, m.authorId))?.role
    : undefined
  return h.div
    .attrs({ "data-sender": "", dir: "auto" })
    .class("-mb-1 flex min-w-0 items-center gap-2 text-[13px] leading-5 font-semibold")
    .children(
      SenderButton(h, who)
        .class("truncate hover:underline", who.bot && "text-[var(--bot)]")
        .style(who.bot ? {} : { color: nameColor(who.color) })
        .children(who.name),
      who.bot
        ? BotBadge(h).class("ms-auto")
        : role && role !== "member"
          ? h.span.class("ms-auto ps-2 text-xs font-normal text-[var(--muted)]").children(tClient(`role.${role}`))
          : null,
    )
}

/** "Forwarded from Name" at the top of a forwarded copy; the name opens their profile. */
const ForwardedFrom = (h: H, who: Who) =>
  h.div
    .attrs({ "data-forwarded": "", dir: "auto" })
    .class("-mb-1 flex min-w-0 items-center gap-1 text-[13px] leading-5 opacity-80")
    .children(
      h.span.class("shrink-0").children(t("select.forwardedFrom")),
      SenderButton(h, who).class("truncate font-semibold hover:underline").children(who.name),
    )

/** A sender's photo or name in a Room: resting the mouse on it shows their card, a click opens their profile. */
const SenderButton = (h: H, who: Who) =>
  h.button
    .attrs({ type: "button", "aria-label": t("members.profileOf", { name: who.name }), "data-sender-open": who.id })
    .on("pointerenter", ({ x, y, pointerType }) =>
      pointerType === "mouse" ? Message.HoveredSender({ memberId: who.id, x, y }) : undefined,
    )
    .on("pointerleave", ({ pointerType }) => (pointerType === "mouse" ? Message.LeftSender() : undefined))
    .on("click", Message.ClickedProfile({ memberId: who.id }))

/** Mine at the end (right in LTR) in the accent color, others at the start; the last of a run gets a tail corner. */
const Bubble = (h: H, mine: boolean, tail: boolean) =>
  h.div.attrs({ "data-bubble": "", dir: "auto" }).class(
    "flex max-w-full min-w-0 flex-col gap-1.5 rounded-xl px-3 py-1.5 text-[15px] leading-relaxed break-words",
    mine ? "bubble-me" : "bg-[var(--surface-2)] text-[var(--ink)]",
    // Physical corners: the bubble's own dir="auto" follows its text, the tail follows the page (the avatar's side).
    tail &&
      (mine
        ? "rounded-br-[5px] rtl:rounded-br-xl rtl:rounded-bl-[5px]"
        : "rounded-bl-[5px] rtl:rounded-bl-xl rtl:rounded-br-[5px]"),
  )

/**
 * Telegram desktop: resting the mouse on a message shows a small reaction button beside it; resting on that opens the
 * quick reactions over it. One click reacts, or takes my reaction back. Mouse only: touch has the long press, and the
 * menu (right click, Shift+F10) has the same reactions for the keyboard and screen readers.
 * The bar sits over the button and grows toward the bubble, but never past the column's start, so it stays on screen.
 */
const HoverReact = (h: H, model: Model, m: ChatMessage, mine: boolean) => [
  h.button
    .attrs({ type: "button", "aria-hidden": "true", tabindex: "-1", "data-hover-react": "" })
    .class(
      // On the side facing the middle: after others' bubbles, before mine.
      mine ? "end-[calc(100%+6px)]" : "start-[calc(100%+6px)]",
      "peer/react pointer-events-none absolute bottom-0 z-10 flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-2)] opacity-0 transition-opacity duration-100 group-hover:pointer-events-auto group-hover:opacity-100 hover:text-[var(--ink)] [@media(pointer:coarse)]:hidden",
      frosted,
    )
    .children(Icon(h, "smile", 16)),
  h.div
    .attrs({ role: "group", "aria-label": t("quickReactions"), "aria-hidden": "true", "data-quick-reactions": "" })
    .class(
      "pointer-events-none absolute bottom-7 z-20 w-max translate-y-1 pb-1 opacity-0 transition-[opacity,translate] duration-150 peer-hover/react:pointer-events-auto peer-hover/react:translate-y-0 peer-hover/react:opacity-100 hover:pointer-events-auto hover:translate-y-0 hover:opacity-100 [@media(pointer:coarse)]:hidden",
    )
    // 100% is the column; the bar is 7 × 36px + its padding and gaps (272px); 34px reaches the button's far edge.
    .style({ [mine ? "insetInlineEnd" : "insetInlineStart"]: "max(0px, calc(100% + 34px - 272px))" })
    .children(
      h.div.class("flex items-center gap-0.5 rounded-full p-1", frosted).children(
        QUICK.map((e) => {
          const on = reactedWith(model.store, m, e)
          return h.button
            .attrs({ type: "button", tabindex: "-1", "aria-label": t("body.react", { emoji: e }) })
            .class(
              "flex h-9 w-9 items-center justify-center rounded-full text-xl outline-none transition-transform duration-100 hover:scale-115 hover:bg-[var(--hover)]",
              on && "bg-[var(--selected)]",
            )
            .on("click", Message.ClickedReact({ messageId: m.id, emoji: e, on: !on }))
            .children(e)
        }),
      ),
    ),
]

/** Telegram's reply swipe on the phone: a message dragged toward the line's start. */
export const REPLY_SWIPE = { toStart: true, toEnd: false, edge: false, threshold: 64 }

/** A message from someone I blocked, folded (Telegram): one quiet line and Show. */
const BlockedRow = (h: H, m: ChatMessage) =>
  h.li
    .key(m.id)
    .attrs({ "data-message-id": m.id, "data-blocked": "" })
    .class("flex justify-center px-4 py-1")
    .children(
      h.span
        .class(
          "inline-flex items-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--bg)_85%,transparent)] px-3 py-1 text-xs text-[var(--muted)] shadow-xs backdrop-blur-sm",
        )
        .children(
          Icon(h, "ban", 13),
          t("blocked.message"),
          h.button
            .attr("type", "button")
            .class("font-medium text-[var(--accent)] hover:underline")
            .on("click", Message.ToggledBlockedMessage({ messageId: m.id }))
            .children(t("blocked.show")),
        ),
    )

export const MessageRow = (
  h: H,
  model: Model,
  m: ChatMessage,
  o: {
    readonly grouped: boolean
    readonly inThread: boolean
    /** The last of a run from one sender: it gets the avatar and the bubble's tail. Default true. */
    readonly last?: boolean
  },
) => {
  if (isFromBlocked(model.store, m) && !model.ui.shownBlocked.includes(m.id)) return BlockedRow(h, m)
  const last = o.last ?? true
  const dir = directory(model.store)
  const who = whoOf(dir, m.authorId)
  const bot = model.store.bots.find((b) => sameId(b.bot.id, m.authorId))
  const mine = sameId(m.authorId, model.store.me?.person.id)
  const room = model.store.conversations[m.conversationId]?.conversation.kind === "room"
  const faces = o.inThread || !room ? null : latestReadFaces(model.store, m.conversationId)
  // Every bubble carries its own time and edited mark (mine, in the main flow, the checks too).
  const meta = mine
    ? Meta(h, model, {
        time: timeLabel(m.createdAt),
        state: o.inThread ? null : messageReceipt(model.store, m.conversationId, m),
        room: room && !o.inThread,
        faces: faces?.messageId === m.id ? faces : null,
        edited: m.editedAt !== null,
      })
    : Meta(h, model, {
        time: timeLabel(m.createdAt),
        state: null,
        room: false,
        edited: m.editedAt !== null,
        receipt: false,
      })
  // Names and avatars only where there are several others: a Room (and its threads), never a 1:1 or Bot chat.
  const named = room && !mine
  const bubbled = inBubble(model, m)
  // Selecting in this flow: no menu, and a click anywhere on the row picks it (Telegram).
  const active = activeSelection(model)
  const selecting = active?.pane === (o.inThread ? "thread" : "main") ? active : null
  const pickable = selecting !== null && selectable(m)
  const picked = pickable && selecting.ids.includes(m.id)
  const row = (mm: MenuParts | null, popup: View.Content<Message> | null) =>
    (mm && model.mobile
      ? // Telegram: on the phone, swipe a message toward the line's start to reply to it.
        h.li.onMount(
          Swipe(REPLY_SWIPE).pipe(
            Mount.map(() => Message.ClickedReply({ draftKey: replyKey(m, o.inThread), messageId: m.id })),
          ),
        )
      : h.li
    )
      .key(m.id)
      .attrs({
        "aria-label": `${who.name}, ${timeLabel(m.createdAt)}`,
        "aria-current": !o.inThread && model.ui.threadRootId === m.id ? "true" : undefined,
        "data-side": mine ? "me" : "other",
        "data-message-id": m.id,
        "aria-selected": pickable ? (picked ? "true" : "false") : undefined,
      })
      .class(
        "group relative flex gap-2 px-4",
        mine && "flex-row-reverse",
        o.grouped ? "py-0.5" : "pt-2.5 pb-0.5",
        !o.inThread && model.ui.threadRootId === m.id && "bg-[var(--selected)]",
        selecting && "ps-12 transition-[padding,background-color] duration-150",
        pickable && "cursor-pointer select-none [&>*:not([data-check])]:pointer-events-none",
        picked && "bg-[var(--selected)]",
      )
      .on("click", () => (pickable ? Message.ToggledSelected({ messageId: m.id }) : undefined))
      .children(
        pickable ? CheckCircle(h, picked) : null,
        // Telegram: the avatar sits beside the run's last bubble, at its bottom.
        named
          ? h.div
              .attr("data-avatar-slot", "")
              .class("w-8 shrink-0 self-end")
              .children(
                last
                  ? SenderButton(h, who)
                      .class("block rounded-full")
                      .children(WhoAvatar(h, model, who, { size: 32, dot: bot ? botDot(model.store, bot) : null }))
                  : null,
              )
          : null,
        // Right click or a long press on the message opens its menu, as in Telegram.
        // Tab reaches it (the kit's tabindex 0), and Shift+F10 or the Menu key opens the menu from the keyboard.
        (mm ? mm.contextTrigger(h.div) : h.div)
          // Telegram desktop: a double click replies; a double tap on a touch screen reacts with the first quick one.
          .on("dblclick", ({ pointerType }) =>
            !mm || model.ui.editing?.messageId === m.id
              ? undefined
              : pointerType === "mouse"
                ? Message.ClickedReply({ draftKey: replyKey(m, o.inThread), messageId: m.id })
                : pointerType === "touch" && canIn(model.store, m.conversationId, "React")
                  ? Message.ClickedReact({
                      messageId: m.id,
                      emoji: QUICK[0],
                      on: !reactedWith(model.store, m, QUICK[0]),
                    })
                  : undefined,
          )
          .class(
            // A long press opens the menu (Copy text is in it), so a touch screen doesn't select the text too.
            "relative flex max-w-[min(85%,42rem)] min-w-0 flex-col rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-[var(--accent)] [@media(pointer:coarse)]:select-none",
            mine ? "items-end" : "items-start",
            m.kind === "approval" && "w-full",
          )
          .children(
            // Only rows with no bubble (cards, deleted, editing) keep the name and time above.
            o.grouped || bubbled || (mine && m.deletedAt === null)
              ? null
              : h.div.class("flex items-baseline gap-2 px-1 pb-0.5").children(
                  !named
                    ? null
                    : SenderButton(h, who)
                        .attr("dir", "auto")
                        .class("text-[13px] font-semibold hover:underline", who.bot && "text-[var(--bot)]")
                        .children(who.name),
                  named && who.bot ? BotBadge(h) : null,
                  h.time.class("text-xs text-[var(--muted)]").children(timeLabel(m.createdAt)),
                ),
            Body(h, model, m, mine, last, o.inThread, meta, named && !o.grouped ? SenderLine(h, model, m, who) : null),
            bubbled ? null : Reactions(h, model, m),
            // In a thread, or in a "single" Bot chat's main flow: the turn's steps, folded under the reply.
            m.kind === "bot-reply" && (o.inThread || m.botTurnId !== null) ? StepsDetails(h, model, m) : null,
            m.kind !== "bot-reply" && m.replyCount > 0 && !o.inThread && !bubbled
              ? h.div.class("mt-1 rounded-xl bg-[var(--surface-2)] px-3 pb-1.5").children(Replies(h, m, false))
              : null,
            mm && !model.mobile && model.ui.editing?.messageId !== m.id && canIn(model.store, m.conversationId, "React")
              ? HoverReact(h, model, m, mine)
              : null,
          ),
        popup,
      )
  return m.deletedAt === null && m.kind !== "approval" && selecting === null
    ? MessageMenu(h, model, m, { inThread: o.inThread, mine }, row)
    : row(null, null)
}

const replyToOf = (model: Model, messageId: string): ReplyTo | null => {
  const q = findMessage(model, messageId)
  return q
    ? {
        id: q.id,
        authorId: q.authorId,
        excerpt: q.deletedAt === null ? messageText(q) : "",
        deleted: q.deletedAt !== null,
      }
    : null
}

/** What a pending message carries: its photos (as picked) or its summary, and the upload's progress. */
const PendingContent = (h: H, p: Pending) => {
  const summary = pendingSummary(p)
  if (summary === null) return null
  const previews = (p.uploads ?? []).filter((u) => u.preview !== "" && u.type.startsWith("image/"))
  return h.div
    .attr("data-pending-content", "")
    .class("flex flex-col gap-1.5")
    .children(
      previews.length > 0
        ? h.div
            .class("-mx-2 -mt-0.5 grid gap-0.5 overflow-hidden rounded-[10px]", previews.length > 1 && "grid-cols-2")
            .style({ width: "min(340px, 72vw)" })
            .children(
              previews.map((u) =>
                h.img.key(u.preview).attrs({ src: u.preview, alt: "" }).class("aspect-square w-full object-cover"),
              ),
            )
        : h.span.attr("dir", "auto").class("font-medium").children(summary),
      p.progress !== undefined && !p.failed
        ? h.div
            .attrs({
              role: "progressbar",
              "aria-label": t("attach.uploading"),
              "aria-valuemin": "0",
              "aria-valuemax": "100",
              "aria-valuenow": String(Math.round(p.progress * 100)),
            })
            .class(
              "h-1 w-full min-w-40 overflow-hidden rounded-full bg-[color-mix(in_srgb,currentColor_15%,transparent)]",
            )
            .children(
              h.div
                .class("h-full rounded-full bg-current transition-[width] duration-200")
                .style({ width: `${Math.max(4, Math.round(p.progress * 100))}%` }),
            )
        : null,
    )
}

export const PendingRow = (h: H, model: Model, p: Pending) => {
  const quoted = p.replyToId ? replyToOf(model, p.replyToId) : null
  return h.li
    .key(p.clientId)
    .attr("data-side", "me")
    .class("flex flex-col items-end gap-0.5 px-4 py-0.5 opacity-70")
    .children(
      Bubble(h, true, false)
        .class("max-w-[min(85%,42rem)]")
        .children(
          quoted ? Quote(h, model, quoted, p.threadRootId ? "thread" : "main") : null,
          PendingContent(h, p),
          p.body === "" ? null : h.span.class("whitespace-pre-wrap").children(p.body),
          p.failed ? null : Meta(h, model, { time: null, state: "pending", room: false }),
        ),
      p.failed
        ? h.p.class("text-xs text-[var(--danger)]").children(
            t("message.notSent"),
            h.button
              .attr("type", "button")
              .class("font-semibold underline")
              .on("click", Message.ClickedRetry({ clientId: p.clientId }))
              .children(t("message.retry")),
          )
        : null,
    )
}

/** Above the composer while it replies to a message: who and what, and ✕ to cancel (Esc too). */
const ReplyStrip = (h: H, model: Model, draftKey: string) => {
  const id = model.ui.replyingTo[draftKey]
  if (!id) return null
  const q = replyToOf(model, id)
  return h.div
    .attrs({ role: "status", "aria-label": t("body.reply") })
    .class(
      "relative before:absolute before:inset-y-1 before:start-1 before:w-[3px] before:rounded-full before:bg-[var(--accent)] mb-1.5 flex items-center gap-2 rounded-md bg-[var(--surface-2)] py-1.5 ps-3 pe-1",
    )
    .children(
      Icon(h, "reply", 16),
      h.div.class("flex min-w-0 flex-1 flex-col text-[13px] leading-snug").children(
        h.span
          .class("font-semibold text-[var(--accent)]")
          .children(
            q
              ? t("composer.replyingTo", { name: whoOf(directory(model.store), q.authorId).name })
              : t("replyingToMessage"),
          ),
        q
          ? h.span
              .attr("dir", "auto")
              .class("truncate text-[var(--ink-2)]")
              .children(oneLine(q.excerpt) || tClient("message.deleted"))
          : null,
      ),
      IconButton(h, { label: t("composer.cancelReply"), icon: "close", size: 16 })
        .class("h-7 w-7 shrink-0")
        .on("click", Message.ClickedCancelReply({ draftKey })),
    )
}

/** Above the room's composer after New thread: its next message opens as a thread; ✕ (or Esc) cancels. */
const StartThreadStrip = (h: H, model: Model, draftKey: string) =>
  model.ui.startingThread !== draftKey
    ? null
    : h.div
        .attrs({ role: "status", "aria-label": t("threads.starting"), "data-starting-thread": "" })
        .class(
          "relative before:absolute before:inset-y-1 before:start-1 before:w-[3px] before:rounded-full before:bg-[var(--accent)] mb-1.5 flex items-center gap-2 rounded-md bg-[var(--surface-2)] py-1.5 ps-3 pe-1",
        )
        .children(
          Icon(h, "thread", 16),
          h.div
            .class("flex min-w-0 flex-1 flex-col text-[13px] leading-snug")
            .children(
              h.span.class("font-semibold text-[var(--accent)]").children(t("threads.starting")),
              h.span.class("truncate text-[var(--ink-2)]").children(t("threads.startingSub")),
            ),
          IconButton(h, { label: t("threads.cancelStart"), icon: "close", size: 16 })
            .class("h-7 w-7 shrink-0")
            .on("click", Message.ClickedCancelStartThread()),
        )

/** `b` continues `a`'s run: same author, same day, within 5 minutes, plain messages. */
const runs = (a: ChatMessage, b: ChatMessage) =>
  a.authorId === b.authorId &&
  sameDay(a.createdAt, b.createdAt) &&
  b.createdAt - a.createdAt < 5 * 60_000 &&
  a.kind === "text" &&
  b.kind === "text"

/** A labelled rule across the list: the day, or "2 replies" under a thread's root. */
export const DayDivider = (h: H, key: string, label: string) =>
  h.li.key(key).attr("role", "separator").class("flex items-center gap-3 px-4 py-3").children(
    h.span.class("h-px flex-1 bg-[var(--rule)]"),
    h.span
      // Opaque: the chip stays readable on any wallpaper or photo.
      .class(
        "rounded-md border border-[var(--rule)] bg-[var(--bg)] px-3 py-0.5 text-xs font-medium text-[var(--muted)]",
      )
      .children(label),
    h.span.class("h-px flex-1 bg-[var(--rule)]"),
  )

/** A message's Bot, as a member of a loaded conversation or one of mine. */
const botOfAuthor = (model: Model, id: string) =>
  model.store.bots.find((b) => b.bot.id === id)?.bot ??
  Object.values(model.store.conversations)
    .flatMap((c) => c.members.bots)
    .find((b) => b.bot.id === id)?.bot ??
  null

/** Day dividers, the "N new messages" divider and author grouping (same author, within 5 minutes, plain messages). */
export const MessageList = (
  h: H,
  model: Model,
  list: ReadonlyArray<ChatMessage>,
  o: {
    readonly inThread: boolean
    readonly unread?: { readonly messageId: string; readonly count: number } | null
    /** What's shown just above the list (a thread's root): no day divider before the first row on its day. */
    readonly after?: ChatMessage
  },
) => {
  const now = Date.now()
  // Steps show folded under their reply (StepsDetails), never as rows of their own.
  const shown = list.filter((m) => !approvalClosed(model.store, m) && m.kind !== "bot-step" && !deletedGone(m))
  return shown.flatMap((m, i) => {
    const prev = shown[i - 1]
    // A "single" Bot chat started over here.
    if (m.kind === "system" && m.ref === "new-conversation")
      return [
        h.li
          .key(m.id)
          .attrs({ role: "separator", "data-divider": "new-conversation" })
          .class("flex items-center gap-3 px-4 py-4 text-xs font-medium text-[var(--muted)]")
          .children(
            h.span.class("h-px flex-1 bg-[var(--rule-strong)]"),
            h.span.class("flex items-center gap-1.5").children(Icon(h, "edit", 13), t("botChat.newConversation")),
            h.span.class("h-px flex-1 bg-[var(--rule-strong)]"),
          ),
      ]
    // Someone asked to use a Bot: a compact system row (its owner answers in it).
    if (m.kind === "bot-request") return [RequestNotice(h, model, m)]
    // "Set up @bot on your computer to use it", with the button that opens the card.
    if (m.kind === "system" && m.ref === RUNNER_SETUP_REF)
      return [RunnerSetupNotice(h, model, m, botOfAuthor(model, m.authorId))]
    const above = prev ?? (i === 0 ? o.after : undefined)
    const newDay = !above || !sameDay(above.createdAt, m.createdAt)
    const next = shown[i + 1]
    const row = MessageRow(h, model, m, {
      grouped: prev !== undefined && runs(prev, m) && o.unread?.messageId !== m.id,
      last: next === undefined || !runs(m, next) || o.unread?.messageId === next.id,
      inThread: o.inThread,
    })
    const unread =
      o.unread?.messageId === m.id
        ? h.li
            .key("unread-divider")
            .attrs({ id: "unread-divider", role: "separator" })
            .class("flex scroll-mt-2 items-center gap-3 px-4 py-2")
            .children(
              h.span.class("h-px flex-1 bg-[var(--accent)] opacity-40"),
              h.span
                .class("rounded-md bg-[var(--accent-soft)] px-3 py-0.5 text-xs font-semibold text-[var(--accent)]")
                .children(newMessagesLabel(o.unread.count)),
              h.span.class("h-px flex-1 bg-[var(--accent)] opacity-40"),
            )
        : null
    const rows = unread ? [unread, row] : [row]
    return newDay ? [DayDivider(h, `day-${m.id}`, dayLabel(m.createdAt, now)), ...rows] : rows
  })
}

/**
 * Who is writing, as the last row of the messages: their photos beside a bubble of three bouncing dots.
 * `where`: the conversationId for its main flow, or a thread root id for that thread.
 */
export const TypingRow = (h: H, model: Model, where: string) => {
  const dir = directory(model.store)
  const ids = Object.keys(model.store.typing[where] ?? {}).filter((id) => !sameId(id, model.store.me?.person.id))
  if (ids.length === 0) return null
  const label = t("typing.words", {
    names: ids.map((id) => whoOf(dir, id).name.split(" ")[0]).join(", "),
    count: ids.length,
  })
  return h.li
    .key("typing")
    .attrs({ "data-typing": "", "aria-label": label })
    .class("flex items-end gap-2 px-4 pt-2.5 pb-0.5")
    .children(
      h.div
        .class("flex shrink-0 -space-x-3 rtl:space-x-reverse")
        .children(...ids.slice(0, 3).map((id) => WhoAvatar(h, model, whoOf(dir, id), { size: 32 }))),
      h.div
        .attr("aria-hidden", "true")
        .class(
          "typing-dots flex h-9 items-center gap-1 rounded-xl rounded-bl-[5px] bg-[var(--surface-2)] px-3.5 rtl:rounded-bl-xl rtl:rounded-br-[5px]",
        )
        .children(h.span, h.span, h.span),
    )
}

type FormatTool = {
  readonly format: Format
  readonly label: Parameters<typeof t>[0]
  readonly icon: IconName
  readonly keys?: string
}
const INLINE_TOOLS: ReadonlyArray<FormatTool> = [
  { format: "bold", label: "format.bold", icon: "bold", keys: "⌘B" },
  { format: "italic", label: "format.italic", icon: "italic", keys: "⌘I" },
  { format: "strike", label: "strike", icon: "strike", keys: "⌘⇧X" },
  { format: "code", label: "format.code", icon: "code", keys: "⌘E" },
  { format: "link", label: "format.link", icon: "link", keys: "⌘K" },
]
const BLOCK_TOOLS: ReadonlyArray<FormatTool> = [
  { format: "bullet", label: "bullets", icon: "bullets" },
  { format: "numbered", label: "numbers", icon: "numbers" },
  { format: "quote", label: "format.quote", icon: "quote" },
  { format: "codeblock", label: "format.codeblock", icon: "codeBlock" },
]

const ToolButton = (h: H, key: string, tool: FormatTool) =>
  h.button
    .attrs({
      type: "button",
      "aria-label": t(tool.label),
      title: tool.keys ? `${t(tool.label)} (${tool.keys})` : t(tool.label),
    })
    .class("inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-2)] hover:bg-[var(--hover)]")
    // Keep the editor's selection: the button mustn't take focus.
    .on("mousedown", Message.Ignored(), { preventDefault: true })
    .on("click", Message.ClickedFormat({ key, format: tool.format }))
    .children(Icon(h, tool.icon, 16))

const EmojiButton = (h: H, key: string, open: boolean) =>
  IconButton(h, { label: t("emoji"), icon: "smile", size: 18 })
    .class("h-9 w-9 shrink-0")
    .attrs({ "aria-expanded": open ? "true" : "false", "aria-haspopup": "dialog" })
    // Keep the editor's selection: the button mustn't take focus.
    .on("mousedown", Message.Ignored(), { preventDefault: true })
    .on("click", Message.ToggledEmoji({ key }))

/** The composer's emoji panel. Stays open while picking. */
const EmojiPanel = (h: H, model: Model, key: string, full: boolean) =>
  h.div
    .attrs({ role: "dialog", "aria-label": t("emoji") })
    .class(
      "absolute start-0 z-30 flex h-80 w-[min(100%,360px)] flex-col overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--bg)] shadow-[var(--shadow)]",
      full ? "top-12" : "bottom-full mb-2",
    )
    .children(EmojiPicker(h, model, (char) => Message.PickedEmoji({ key, char })))

/** Search, category tabs (Recent first when there are some), and one category's grid. */
const EmojiPicker = (h: H, model: Model, pick: (char: string) => Message) => {
  const e = model.ui.emoji!
  const recent = model.ui.recentEmoji
  const tab = e.tab
  const category = EMOJI_CATEGORIES.find((c) => c.id === tab)
  const [heading, list]: [string, ReadonlyArray<Emoji>] = e.query.trim()
    ? [t("emoji.search"), searchEmoji(e.query)]
    : tab === "recent" && recent.length > 0
      ? [t("emoji.recent"), recent.map((char) => ({ char, words: [] }))]
      : [category?.label ?? EMOJI_CATEGORIES[0]!.label, category?.emojis ?? EMOJI_CATEGORIES[0]!.emojis]
  const tabButton = (id: string, label: string, icon: string | null) =>
    h.button
      .attrs({ type: "button", role: "tab", "aria-label": label, title: label })
      .attr("aria-selected", !e.query.trim() && id === tab ? "true" : "false")
      .class(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-lg text-[var(--ink-2)] hover:bg-[var(--hover)]",
        !e.query.trim() && id === tab && "bg-[var(--selected)]",
      )
      .on("mousedown", Message.Ignored(), { preventDefault: true })
      .on("click", Message.PickedEmojiTab({ tab: id }))
      .children(icon ?? Icon(h, "clock", 16))
  return [
    h.div.class("p-2 pb-1").children(
      h.input
        .attrs({ type: "search", "aria-label": t("emoji.search"), placeholder: t("emoji.search") })
        .class(
          "h-9 w-full rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 text-sm outline-none focus:border-[var(--accent)]",
        )
        .value(e.query)
        .on("input", ({ value }) => Message.ChangedEmojiQuery({ value }))
        // Enter mustn't submit the composer's form, which would send the draft.
        .on("keydown", (k) => (k.key === "Enter" ? Message.Ignored() : undefined), { preventDefault: true }),
    ),
    h.div
      .attrs({ role: "tablist", "aria-label": t("emojiCategories") })
      .class("flex gap-0.5 overflow-x-auto border-b border-[var(--rule)] px-2 pb-1")
      .children(
        recent.length > 0 ? tabButton("recent", t("emoji.recent"), null) : null,
        EMOJI_CATEGORIES.map((c) => tabButton(c.id, c.label, c.icon)),
      ),
    h.div.class("min-h-0 flex-1 overflow-y-auto px-2 pb-2").children(
      h.p.class("sticky top-0 bg-[var(--bg)] py-1.5 text-xs font-medium text-[var(--muted)]").children(heading),
      list.length === 0
        ? h.p.class("py-8 text-center text-sm text-[var(--muted)]").children(t("emoji.none"))
        : h.div.class("grid grid-cols-8").children(
            list.map((x) =>
              h.button
                .key(x.char)
                .attrs({ type: "button", "aria-label": x.char, title: x.words[0] ?? x.char })
                .class("flex h-9 w-full items-center justify-center rounded-lg text-2xl hover:bg-[var(--hover)]")
                .on("mousedown", Message.Ignored(), { preventDefault: true })
                .on("click", pick(x.char))
                .children(x.char),
            ),
          ),
    ),
  ]
}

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

/** "Also send to room": a shadcn checkbox row along the composer pill's bottom. */
const AlsoSend = (h: H, model: Model, label: string) =>
  h.label.class("flex w-fit cursor-pointer items-center gap-2 text-[13px] text-[var(--ink-2)] select-none").children(
    h.span.class("relative flex h-4 w-4 shrink-0").children(
      h.input
        .attr("type", "checkbox")
        .class(
          "peer h-4 w-4 cursor-pointer appearance-none rounded-[4px] border border-[var(--rule-strong)] bg-[var(--bg)] shadow-xs transition-colors checked:border-[var(--accent)] checked:bg-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]",
        )
        .checked(model.ui.alsoSendToRoom)
        .on("change", Message.ToggledAlsoSend()),
      h.span
        .attr("aria-hidden", "true")
        .class(
          "pointer-events-none absolute inset-0 hidden items-center justify-center text-[var(--accent-ink)] peer-checked:flex",
        )
        .children(Icon(h, "check", 12)),
    ),
    label,
  )

export const Composer = (
  h: H,
  model: Model,
  o: { readonly draftKey: string; readonly placeholder: string; readonly alsoSendLabel: string | null },
) => {
  const draft = model.ui.drafts[o.draftKey] ?? ""
  const target = draftTarget(model, o.draftKey)
  // Without the room's right to write here, a line in place of the composer (SPEC permissions §A).
  if (target) {
    const root = target.threadRootId ? findMessage(model, target.threadRootId) : undefined
    const flag = target.threadRootId
      ? (root?.replyCount ?? 0) > 0
        ? "SendInThreads"
        : "CreateThreads"
      : "SendMessages"
    if (!canIn(model.store, target.conversationId, flag))
      return h.div.class("shrink-0 px-3 pb-3").children(
        h.p
          .attr("role", "status")
          .class(
            "glass flex min-h-12 items-center justify-center gap-2 rounded-3xl px-4 text-center text-sm text-[var(--muted)]",
          )
          .children(Icon(h, "lock", 15), t(target.threadRootId ? "perm.cantReply" : "perm.cantSend")),
      )
  }
  const q = mentionQuery(draft)
  const candidates: ReadonlyArray<MentionCandidate> =
    q && target
      ? mentionCandidates(
          mentionMembers(model, target.conversationId),
          q.query,
          model.store.me?.person.id ?? null,
          mentionGuests(model, target.conversationId, q.query),
          contactIds(model.store),
        )
      : []
  const groupRows = q && target ? groupMentionRows(model, target.conversationId, q.query) : []
  const total = groupRows.length + candidates.length
  const index = Math.min(model.ui.mentionIndex, Math.max(0, total - 1))
  const listId = `mentions-${o.draftKey.replace(/[^a-z0-9]/gi, "")}`
  const at = model.ui.selection?.key === o.draftKey ? model.ui.selection : null
  const full = model.ui.fullEditor === o.draftKey
  const emojiOpen = model.ui.emoji?.key === o.draftKey
  const emoji = EmojiButton(h, o.draftKey, emojiOpen)
  // A click anywhere else closes the panel; the composer sits above this so its own clicks still land.
  const outside = emojiOpen ? h.div.class("fixed inset-0 z-10").on("click", Message.ClosedEmoji()) : null
  const send = h.button
    .attrs({ type: "submit", "aria-label": t("composer.send"), title: full ? t("sendCmdEnter") : t("sendEnter") })
    .class(
      full
        ? "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-40"
        : // Its own glass circle beside the pill (Telegram); filled with the accent once there's something to send.
          "glass glass-send inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--muted)] transition-colors",
    )
    .disabled(draft.trim() === "" || overLimit(draft))
    .children(Icon(h, "send", 17))
  // An empty composer's send circle is the mic: hold to record a voice message (Telegram).
  const mic = h.button
    .attrs({ type: "button", "aria-label": t("voice.hold"), title: t("voice.hold"), "data-mic": "" })
    .class(
      "glass inline-flex h-12 w-12 shrink-0 touch-none items-center justify-center rounded-full text-[var(--ink-2)] transition-colors select-none",
      model.ui.recording?.draftKey === o.draftKey && "scale-110 !bg-[var(--danger)] !text-white",
    )
    .on("pointerdown", ({ x }) => Message.PressedMic({ draftKey: o.draftKey, x }), { capturePointer: true })
    .on("pointermove", ({ x }) => (model.ui.recording ? Message.MovedMic({ x }) : undefined))
    .on("pointerup", Message.ReleasedMic({ cancel: false }))
    .on("pointercancel", Message.ReleasedMic({ cancel: true }))
    .children(CIcon(h, "mic", 20))
  const attachOpen = model.ui.attach?.draftKey === o.draftKey
  const clip = h.button
    .attrs({
      type: "button",
      "aria-label": t("attach.title.menu"),
      title: t("attach.title.menu"),
      "aria-expanded": attachOpen ? "true" : "false",
      "aria-haspopup": "dialog",
      "data-attach": "",
    })
    .class(
      "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--ink-2)] hover:bg-[var(--hover)] hover:text-[var(--ink)]",
      attachOpen && "text-[var(--accent)]",
    )
    .on("mousedown", Message.Ignored(), { preventDefault: true })
    .on("click", Message.ToggledAttach({ draftKey: o.draftKey }))
    .children(CIcon(h, "paperclip", 19))
  const expand = IconButton(h, {
    label: full ? t("collapseEditor") : t("expandEditor"),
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
      "aria-controls": total > 0 ? listId : undefined,
      "aria-expanded": total > 0 ? "true" : "false",
      // Empty, dir=auto is LTR and the placeholder reads backwards: follow the page until there is text.
      dir: draft === "" ? undefined : "auto",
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
        picking: total > 0,
        multiline: full,
      }).pipe(Mount.map(editorEvent(o.draftKey))),
    )
  const menu =
    at && at.start < at.end && !full
      ? h.div
          .attrs({ role: "toolbar", "aria-label": t("format.bar") })
          .class(
            "absolute z-30 flex -translate-x-1/2 -translate-y-full items-center gap-0.5 rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-0.5 shadow-[var(--shadow)]",
          )
          .style({ left: `${Math.max(90, at.x)}px`, top: `${at.y - 6}px` })
          .children(INLINE_TOOLS.map((t) => ToolButton(h, o.draftKey, t)))
      : null
  const form = h.form
    .class(full ? "relative flex flex-col gap-2" : "relative flex items-end gap-2", (emojiOpen || attachOpen) && "z-20")
    .on("submit", Message.SubmittedDraft({ draftKey: o.draftKey }), { preventDefault: true })
    .children(
      full
        ? [
            h.div
              .attrs({ role: "toolbar", "aria-label": t("formatting") })
              .class("flex flex-wrap items-center gap-0.5 border-b border-[var(--rule)] pb-2")
              .children(
                INLINE_TOOLS.map((t) => ToolButton(h, o.draftKey, t)),
                h.span.class("mx-1 h-5 w-px bg-[var(--rule)]"),
                BLOCK_TOOLS.map((t) => ToolButton(h, o.draftKey, t)),
                h.span.class("mx-1 h-5 w-px bg-[var(--rule)]"),
                emoji,
                h.span.class("flex-1"),
                expand,
              ),
            editor,
            h.div
              .class("flex items-center justify-end gap-2")
              .children(
                o.alsoSendLabel ? h.div.class("me-auto").children(AlsoSend(h, model, o.alsoSendLabel)) : null,
                h.span.class("text-xs text-[var(--muted)]").children(t("cmdEnterToSend")),
                send,
              ),
          ]
        : [
            // A floating glass pill: emoji, the text, expand; the send circle sits beside it.
            h.div
              .class(
                "glass flex min-h-12 min-w-0 flex-1 flex-col rounded-3xl p-1.5 focus-within:outline-2 focus-within:outline-[var(--accent)]",
              )
              .children(
                h.div.class("flex min-w-0 items-end gap-1").children(emoji, editor, clip, expand),
                o.alsoSendLabel
                  ? h.div
                      .class("mx-2 mb-0.5 border-t border-[var(--rule)] pt-1.5")
                      .children(AlsoSend(h, model, o.alsoSendLabel))
                  : null,
              ),
            draft.trim() === "" ? mic : send,
          ],
      menu,
      emojiOpen ? EmojiPanel(h, model, o.draftKey, full) : null,
    )
  return (
    h.div
      .class("relative shrink-0 px-3 pb-3", attachOpen && "z-20")
      // Pasted files (a screenshot) open the attach menu with them; pasted text stays the editor's.
      .on(
        "paste",
        ({ files }) => (files.length > 0 ? Message.DroppedFiles({ draftKey: o.draftKey, files }) : undefined),
        {
          preventDefault: true,
        },
      )
      .children(
        total > 0
          ? h.ul
              .attrs({ id: listId, role: "listbox", "aria-label": t("composer.mention") })
              .class(
                "absolute inset-x-3 bottom-full z-40 mb-1 overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--bg)] py-1 shadow-[var(--shadow)]",
              )
              .children(
                GroupMentionOptions(h, groupRows, index, (handle) =>
                  Message.PickedMention({ draftKey: o.draftKey, handle }),
                ),
                candidates.map((w, j) => {
                  const i = j + groupRows.length
                  return h.li.key(w.id).children(
                    h.button
                      .attrs({ type: "button", role: "option", "aria-selected": i === index ? "true" : "false" })
                      .class(
                        "flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm",
                        i === index ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]",
                      )
                      .on("mousedown", Message.Ignored(), { preventDefault: true })
                      .on("click", Message.PickedMention({ draftKey: o.draftKey, handle: w.handle }))
                      .children(
                        WhoAvatar(h, model, w, { size: 26 }),
                        h.span.attr("dir", "auto").class("font-medium").children(w.name),
                        w.bot ? BotBadge(h) : null,
                        h.span.attrs({ dir: "ltr" }).class("text-[var(--muted)]").children(`@${w.handle}`),
                        w.guest
                          ? h.span.class("ms-auto text-xs text-[var(--muted)]").children(t("composer.guest"))
                          : null,
                      ),
                  )
                }),
              )
          : null,
        full ? null : [StartThreadStrip(h, model, o.draftKey), ReplyStrip(h, model, o.draftKey)],
        TooLong(h, draft),
        full
          ? // The full editor: a large panel over the page; the draft is the same one.
            h.div.class("fixed inset-0 z-40 flex items-center justify-center p-4").children(
              // A click outside the panel collapses it back into the composer; the draft stays.
              h.button
                .attrs({ type: "button", tabindex: "-1", "aria-hidden": "true", "data-full-editor-scrim": "" })
                .class("absolute inset-0 cursor-default bg-black/40")
                .on("click", Message.ToggledFullEditor({ key: o.draftKey })),
              h.div
                .attrs({ role: "dialog", "aria-modal": "true", "aria-label": t("writeMessage") })
                .class(
                  "relative flex w-full max-w-3xl flex-col rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-3 shadow-[var(--shadow)]",
                )
                // In the dialog, so the overlay doesn't hide which message this replies to.
                .children(outside, StartThreadStrip(h, model, o.draftKey), ReplyStrip(h, model, o.draftKey), form),
            )
          : [outside, form],
        full ? null : RecordingStrip(h, model, o.draftKey),
        full ? null : AttachPanel(h, model, o.draftKey),
      )
  )
}

export const ConversationPane = (h: H, model: Model, conversationId: string) => {
  const view = model.store.conversations[conversationId]
  const list = model.store.messages[conversationId]
  if (!view || !list) {
    return h.div
      .class("flex flex-1 items-center justify-center text-sm text-[var(--muted)]")
      .attr("role", "status")
      .children(t("common.loading"))
  }
  const c = view.conversation
  const room =
    c.kind === "room" && c.groupId
      ? model.store.groups[c.groupId]?.rooms.find((r) => r.room.conversationId === c.id)?.room
      : undefined
  const bot = c.kind === "bot-chat" ? view.members.bots[0] : undefined
  const blockedWith = blockedPartner(model.store, c.kind, view.members.people)
  const placeholder = bot
    ? t("placeholder.bot", { name: bot.bot.displayName })
    : room
      ? t("placeholder.room", { room: room.name })
      : t("placeholder.person", {
          name: (() => {
            const p = view.members.people.find((x) => !sameId(x.person.id, model.store.me?.person.id))
            return p ? shownName(p.person) : ""
          })(),
        }).trim()
  return (
    h.section
      .attr("aria-label", t("conversation"))
      .class("glass-frame relative flex min-h-0 min-w-0 flex-1 flex-col")
      // Files dropped anywhere on the conversation open the attach menu with them.
      .dropTarget({ accepts: ["Files"], dropEffect: "copy" })
      .on("dragenter", Message.DraggedFiles({ over: true }))
      .on("dragleave", Message.DraggedFiles({ over: false }))
      .on("drop", ({ files }) => Message.DroppedFiles({ draftKey: conversationId, files }))
      .children(
        model.ui.dropping
          ? h.div
              .attr("aria-hidden", "true")
              .class(
                "pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[color-mix(in_srgb,var(--bg)_85%,transparent)] text-[var(--accent)] backdrop-blur-sm",
              )
              .children(CIcon(h, "paperclip", 32), h.span.class("text-sm font-semibold").children(t("attach.dropHere")))
          : null,
        activeSelection(model)?.pane === "main" ? SelectBar(h, model, true) : ConversationHeader(h, model, view),
        bot ? NeedsYouStrip(h, model, bot) : null,
        bot ? BotChatRunner(h, model, bot.bot) : null,
        // column-reverse keeps the newest message in view as more arrive; "none" leaves the plain background.
        h.div
          .attr("data-wallpaper", "")
          .class("glass-scroll flex min-h-0 flex-1 flex-col-reverse overflow-y-auto")
          .children(
            h.ol
              .attr("aria-label", t("body.messages"))
              .class("pt-4 pb-2")
              .children(
                list.length === 0
                  ? h.li
                      .class("px-6 py-16 text-center text-sm text-[var(--muted)]")
                      .children(h.span.class("rounded-md bg-[var(--bg)] px-3 py-1").children(t("body.empty")))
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
                TypingRow(h, model, conversationId),
              ),
          ),
        blockedWith
          ? BlockedBar(h, blockedWith.person.id)
          : Composer(h, model, { draftKey: conversationId, placeholder, alsoSendLabel: null }),
      )
  )
}

/** In a Chat with someone I blocked, the composer gives way to this (Telegram). */
const BlockedBar = (h: H, personId: string) =>
  h.div
    .attr("data-blocked-bar", "")
    .class(
      "m-2 flex items-center justify-center gap-3 rounded-2xl border border-[var(--rule)] bg-[color-mix(in_srgb,var(--bg)_90%,transparent)] px-4 py-3 text-sm shadow-xs backdrop-blur-md",
    )
    .children(
      h.span.class("text-[var(--muted)]").children(t("blocked.you")),
      h.button
        .attr("type", "button")
        .class("font-semibold text-[var(--accent)] hover:underline")
        .on("click", Message.ClickedBlock({ personId, block: false }))
        .children(t("blocked.unblock")),
    )

export const EmptyPane = (h: H) =>
  h.div
    .class("flex flex-1 flex-col")
    .children(
      h.div.class("open-list p-2 ps-3").children(OpenListButton(h, "pill", false)),
      h.div
        .class("flex flex-1 flex-col items-center justify-center gap-2 text-center text-[var(--muted)]")
        .children(Icon(h, "chat", 40), h.p.class("text-sm").children(t("pickChat"))),
    )

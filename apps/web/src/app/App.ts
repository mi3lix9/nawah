import { SignInRequest, SignUpRequest, type LiveEvent, type Message as ChatMessageT } from "@nawah/contracts"
import { Effect, Schema, Stream } from "effect"
import { Command, Component, Router, Subscription } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import {
  ackFor,
  applyBootstrap,
  applyFormat,
  applyLive,
  chunks,
  expireTyping,
  firstUnread,
  markConversationRead,
  messageReceipt,
  needsOlder,
  PRELOAD_CONCURRENCY,
  preloadTargets,
  UNREAD_PAGES,
  sameId,
} from "@nawah/client"
import { type ConversationView as ConversationViewT, NawahClient } from "@nawah/client"
import {
  BOT_FORM_ERROR,
  botHandleInput,
  emptyStore,
  isBotHandle,
  isRoomName,
  roomNameInput,
  upsertMessage,
} from "@nawah/client"
import {
  applyMention,
  changeDraft,
  draftTarget,
  mentionMembers,
  mentionCandidates,
  mentionQuery,
  overLimit,
  retrySend,
  sendFailed,
  sendSucceeded,
  submitDraft,
} from "../features/conversation/update.ts"
import { photoKey } from "../features/group/photo.ts"
import { view } from "../shell/view.ts"
import * as C from "./commands.ts"
import { Message, replyInValue } from "./messages.ts"
import { Busy, IDLE_TICKS, initialModel, initialUi, Model, Sheet, Theme, type Model as ModelT } from "./model.ts"
import { AppRoute, Nav } from "./route.ts"
import {
  fitThreadWidth,
  lastActiveRoot,
  mentionsBot,
  openConversationId,
  rootOf,
  threadName,
  unknownApprovals,
} from "./select.ts"

/** Navigation Commands require the Router services, which the mount provides. */
type Cmd = Command.Command<Message | Component.Noop, Router.Services>

/** What a route needs loaded. Every visit refetches, so a reconnect or a stale cache heals itself. */
export const routeLoads = (model: ModelT): Array<Cmd> => {
  if (model.boot !== "signed-in") return []
  const route = model.route
  switch (route._tag) {
    case "Conversation":
      return [C.OpenConversation.make({ conversationId: route.params.conversationId })]
    case "Group":
      return [C.OpenGroup.make({ groupId: route.params.groupId })]
    case "Room": {
      const open = openConversationId(model)
      return [
        C.OpenGroup.make({ groupId: route.params.groupId }),
        ...(open ? [C.OpenConversation.make({ conversationId: open })] : []),
      ]
    }
    case "Inbox":
      return [C.LoadInbox.make()]
    case "Me":
    case "New":
      return [C.LoadMePage.make()]
    case "Join":
      return [C.PreviewInvite.make({ code: route.params.code })]
    default:
      return []
  }
}

type Step = { model: ModelT; cmds: Array<Cmd> }

const withUnread = (model: ModelT, unread: ModelT["ui"]["unread"]): ModelT => ({
  ...model,
  ui: { ...model.ui, unread },
})

/** Opens the conversation at its first unread: loads older pages to reach it (at most UNREAD_PAGES), then scrolls to it once. */
const settleUnread = (model: ModelT): Step => {
  const u = model.ui.unread
  const list = u ? model.store.messages[u.conversationId] : undefined
  if (!u || !list || u.scrolled || u.loading || u.conversationId !== openConversationId(model))
    return { model, cmds: [] }
  if (needsOlder(list, u.seq) && u.pages < UNREAD_PAGES) {
    return {
      model: withUnread(model, { ...u, loading: true, pages: u.pages + 1 }),
      cmds: [C.LoadOlder.make({ conversationId: u.conversationId, beforeSeq: list[0]!.seq })],
    }
  }
  const first = firstUnread(list, u.seq, model.store.me?.person.id ?? null)
  return { model: withUnread(model, { ...u, scrolled: true }), cmds: first ? [C.ScrollToUnread.make()] : [] }
}

/** Adds delivered marks to the batch (highest seq per conversation); the first one starts the 1 s wait. */
const queueAcks = (model: ModelT, marks: ReadonlyArray<{ conversationId: string; seq: number }>): Step => {
  if (marks.length === 0) return { model, cmds: [] }
  const acks = [...model.ui.acks]
  for (const m of marks) {
    const i = acks.findIndex((a) => a.conversationId === m.conversationId)
    if (i < 0) acks.push(m)
    else if (acks[i]!.seq < m.seq) acks[i] = m
  }
  return {
    model: { ...model, ui: { ...model.ui, acks, ackWait: true } },
    cmds: model.ui.ackWait ? [] : [C.WaitAcks.make()],
  }
}

/** Opens a message's menu; for my main-flow message it also loads "Read by". */
const openMenu = (model: ModelT, messageId: string): Step => {
  const open = openConversationId(model)
  const m = open ? model.store.messages[open]?.find((x) => x.id === messageId) : undefined
  const mine = open !== null && m !== undefined && messageReceipt(model.store, open, m) !== null
  return {
    model: {
      ...model,
      ui: { ...model.ui, menuFor: messageId, readBy: mine ? { messageId, list: null, open: false } : null },
    },
    cmds: mine ? [C.LoadReadBy.make({ messageId })] : [],
  }
}

/**
 * Clears the open conversation's unread mark here and on the server. First, once per visit, it keeps
 * the mark as it was in `ui.unread`, so the "N new messages" divider survives the mark moving.
 */
const readOpen = (model: ModelT): Step => {
  const open = openConversationId(model)
  const list = open ? model.store.messages[open] : undefined
  const view = open ? model.store.conversations[open] : undefined
  if (!open || !list) return { model, cmds: [] }
  if (view && model.ui.unread?.conversationId !== open) {
    model = withUnread(model, {
      conversationId: open,
      seq: view.lastReadSeq,
      until: list.at(-1)?.seq ?? 0,
      pages: 0,
      loading: false,
      scrolled: false,
    })
  }
  const last = list.at(-1)?.seq ?? 0
  const row = model.store.home.find(
    (r) =>
      (r.type === "conversation" && r.conversation.id === open && r.unread) ||
      (r.type === "group" && (r.singleRoomConversationId === open || r.unreadRooms > 0)),
  )
  const known = model.store.conversations[open]?.lastReadSeq ?? 0
  const settled = settleUnread({ ...model, store: markConversationRead(model.store, open, last) })
  return {
    model: settled.model,
    cmds: [...(last > known || row ? [C.MarkRead.make({ conversationId: open, seq: last })] : []), ...settled.cmds],
  }
}

/** A conversation's newest page arrived (opened, refetched or preloaded). */
const loadedConversation = (base: ModelT, view: ConversationViewT, messages: ReadonlyArray<ChatMessageT>): Step => {
  const id = view.conversation.id
  const unknown = unknownApprovals(base.store, messages)
  const loadApprovals = unknown.length ? [C.LoadApprovals.make({ ids: unknown })] : []
  // A refetch brings the newest page: keep older pages loaded before it.
  const first = messages[0]?.seq ?? Infinity
  const older = (base.store.messages[id] ?? []).filter((m) => m.seq < first)
  const last = messages.at(-1)?.seq
  const acked = queueAcks(
    {
      ...base,
      store: {
        ...base.store,
        conversations: { ...base.store.conversations, [id]: view },
        messages: { ...base.store.messages, [id]: [...older, ...messages] },
      },
    },
    last ? [{ conversationId: id, seq: last }] : [],
  )
  let model = acked.model
  const c = view.conversation
  if (
    model.route._tag === "Conversation" &&
    model.route.params.conversationId === id &&
    c.kind === "room" &&
    c.groupId &&
    c.roomId
  ) {
    return {
      model,
      cmds: [
        go(Nav.Room.replace({ params: { groupId: c.groupId, roomId: c.roomId } })),
        ...loadApprovals,
        ...acked.cmds,
      ],
    }
  }
  // Messages missed while offline sit past `until`: count them as new.
  const u = model.ui.unread
  if (u?.conversationId === id && last !== undefined && u.until < last && u.seq < last)
    model = withUnread(model, { ...u, until: last })
  const read = readOpen(model)
  model = read.model
  const cmds = [...read.cmds, ...loadApprovals, ...acked.cmds]
  // Owner decision: opening a Bot chat opens its last active thread, once per visit.
  if (model.ui.openLastThread && c.kind === "bot-chat" && openConversationId(model) === id) {
    const root = model.ui.threadRootId === null ? lastActiveRoot(messages) : null
    model = { ...model, ui: { ...model.ui, openLastThread: false, threadRootId: root?.id ?? null } }
    if (root) cmds.push(C.OpenThread.make({ rootId: root.id }))
  }
  return { model, cmds }
}

/** Starts queued preloads while fewer than PRELOAD_CONCURRENCY are in flight. */
const startPreloads = (model: ModelT): Step => {
  const n = Math.max(0, PRELOAD_CONCURRENCY - model.ui.preloading)
  const ids = model.ui.preloads.slice(0, n)
  return {
    model: {
      ...model,
      ui: { ...model.ui, preloads: model.ui.preloads.slice(n), preloading: model.ui.preloading + ids.length },
    },
    cmds: ids.map((conversationId) => C.Preload.make({ conversationId })),
  }
}

const withToast = (model: ModelT, text: string): { model: ModelT; cmds: Array<Cmd> } => {
  const id = (model.ui.toast?.id ?? 0) + 1
  return { model: { ...model, ui: { ...model.ui, toast: { id, text } } }, cmds: [C.ExpireToast.make({ id })] }
}

/** Runs `cmd` unless the action `key` is already in flight (SPEC: one Group per click). */
const once = (model: ModelT, key: string, cmd: Cmd): { model: ModelT; cmds: Array<Cmd> } =>
  model.ui.busy.includes(key)
    ? { model, cmds: [] }
    : { model: { ...model, ui: { ...model.ui, busy: [...model.ui.busy, key] } }, cmds: [cmd] }

const done = (model: ModelT, ...keys: ReadonlyArray<string>): ModelT => ({
  ...model,
  ui: { ...model.ui, busy: model.ui.busy.filter((k) => !keys.includes(k)) },
})

/** Starts loading the Group photos the store names that the cache doesn't have yet. */
const withPhotos = (model: ModelT): { model: ModelT; cmds: Array<Cmd> } => {
  const groups = [
    ...model.store.home.flatMap((r) => (r.type === "group" ? [r.group] : [])),
    ...Object.values(model.store.groups).map((v) => v.group),
  ]
  const photos = { ...model.ui.photos }
  const cmds: Array<Cmd> = []
  for (const g of groups) {
    const key = photoKey(g)
    if (key === null || key in photos) continue
    photos[key] = ""
    cmds.push(C.LoadGroupPhoto.make({ groupId: g.id, key }))
  }
  return cmds.length ? { model: { ...model, ui: { ...model.ui, photos } }, cmds } : { model, cmds }
}

/** Owner and admins edit a Group's name and photo (the server checks too). */
const canEditGroup = (model: ModelT, groupId: string) => {
  const role = model.store.groups[groupId]?.me.role
  return role === "owner" || role === "admin"
}

const signedOut = (model: ModelT): ModelT => ({
  ...model,
  boot: "signed-out",
  connection: "connecting",
  store: emptyStore,
  ui: initialUi(model.ui.sessionId, model.ui.theme, model.ui.listWidth, model.ui.threadWidth),
})

const isMain = (event: LiveEvent) =>
  event._tag === "MessageUpserted" && (event.message.threadRootId === null || event.message.alsoSentToRoom)

const heartbeat = (model: ModelT) =>
  C.Heartbeat.make({ clientId: model.ui.sessionId, idle: model.ui.quietTicks >= IDLE_TICKS })

const go = <C extends Command.Command<any, any>>(cmd: C) => Command.asNoop(cmd)

const AuthFields = { email: "email", password: "password", handle: "handle", displayName: "displayName" } as const

export const App = Html.component({
  name: "App",
  props: Schema.Struct({
    route: AppRoute,
    sessionId: Schema.String,
    theme: Theme,
    listWidth: Schema.Number,
    threadWidth: Schema.optionalKey(Schema.Number),
    windowWidth: Schema.Number,
    mobile: Schema.Boolean,
    t3: Schema.Boolean,
  }),
  model: Model,
  message: Message,
}).make({
  init: ($) => {
    const model = initialModel($.props)
    return $.set(model).run(C.Restore.make())
  },
  update: {
    // ---- session ----------------------------------------------------------------
    Restored: ($, { person }) =>
      person ? $.evolve({ boot: "signed-in" }) : $.evolve({ boot: "signed-out", connection: "connecting" }),
    ChangedAuthField: ($, { field, value }) =>
      $.evolve({ auth: (a) => ({ ...a, [AuthFields[field]]: value, error: null }) }),
    ToggledAuthMode: ($) =>
      $.evolve({ auth: (a) => ({ ...a, mode: a.mode === "sign-in" ? "sign-up" : "sign-in", error: null }) }),
    SubmittedAuth: ($) => {
      const a = $.model.auth
      if (a.mode === "sign-in") {
        if (Schema.decodeUnknownOption(SignInRequest)(a)._tag === "None") {
          return $.evolve({ auth: { ...a, error: "Enter your email and a password of at least 8 characters." } })
        }
        return $.evolve({ auth: { ...a, busy: true, error: null } }).run(
          C.SignIn.make({ email: a.email, password: a.password }),
        )
      }
      if (Schema.decodeUnknownOption(SignUpRequest)(a)._tag === "None") {
        return $.evolve({
          auth: {
            ...a,
            error:
              "Use a real email, 8+ character password, a handle of 3–30 lowercase letters, digits or _, and a name.",
          },
        })
      }
      return $.evolve({ auth: { ...a, busy: true, error: null } }).run(
        C.SignUp.make({ email: a.email, password: a.password, handle: a.handle, displayName: a.displayName }),
      )
    },
    SignedIn: ($) => $.evolve({ boot: "signed-in", auth: (a) => ({ ...a, busy: false, password: "", error: null }) }),
    FailedAuth: ($, { reason }) => $.evolve({ auth: (a) => ({ ...a, busy: false, error: reason }) }),
    ClickedSignOut: ($) => $.run(C.SignOut.make()),
    SignedOut: ($) => $.set(signedOut($.model)),
    EndedSession: ($) => {
      const t = withToast(signedOut($.model), "Your session ended. Sign in again.")
      return $.set(t.model).run(...t.cmds)
    },

    // ---- shell ------------------------------------------------------------------
    ChangedRoute: ($, { route }) => {
      const open = openConversationId({ ...$.model, route })
      const model: ModelT = {
        ...$.model,
        route,
        ui: {
          ...$.model.ui,
          threadRootId: null,
          openLastThread: true,
          menuFor: null,
          groupMenu: false,
          editing: null,
          sheet: null,
          missing: null,
          readBy: null,
          // The divider stays while I'm in the conversation (a Conversation → Room redirect included).
          unread: $.model.ui.unread?.conversationId === open ? $.model.ui.unread : null,
        },
      }
      const read = readOpen(model)
      return $.set(read.model).run(...routeLoads(model), ...read.cmds)
    },
    ChangedViewport: ($, { mobile }) => $.evolve({ mobile }),
    // The chosen thread width is kept; the view shows it clamped to the window (fitThreadWidth).
    ResizedWindow: ($, { width }) => $.evolve({ windowWidth: width }),
    Connected: ($) =>
      $.evolve({ connection: "online" }).run(C.Bootstrap.make(), ...routeLoads($.model), heartbeat($.model)),
    Disconnected: ($) => $.evolve({ connection: "offline" }),
    TickedHeartbeat: ($) => {
      const model: ModelT = { ...$.model, ui: { ...$.model.ui, quietTicks: $.model.ui.quietTicks + 1 } }
      return $.set(model).run(heartbeat(model))
    },
    Interacted: ($) => {
      if ($.model.ui.quietTicks === 0) return $.model
      const model: ModelT = { ...$.model, ui: { ...$.model.ui, quietTicks: 0 } }
      // Back from idle: say so now rather than at the next tick.
      return $.model.ui.quietTicks >= IDLE_TICKS ? $.set(model).run(heartbeat(model)) : $.set(model)
    },
    Bootstrapped: ($, r) => {
      const p = withPhotos({ ...$.model, store: applyBootstrap($.model.store, r) })
      // Preloaded like WhatsApp: opening a chat shows its messages at once.
      const q = startPreloads({ ...p.model, ui: { ...p.model.ui, preloads: preloadTargets(p.model.store) } })
      return $.set(q.model).run(...p.cmds, ...q.cmds, C.MarkAllDelivered.make())
    },
    ElapsedAcks: ($) =>
      $.evolve({ ui: (u) => ({ ...u, acks: [], ackWait: false }) }).run(
        ...chunks($.model.ui.acks).map((marks) => C.MarkDelivered.make({ marks })),
      ),
    ReceivedEvent: ($, { event }) => {
      const open = openConversationId($.model)
      let model: ModelT = { ...$.model, store: applyLive($.model.store, event, { openConversationId: open }) }
      const cmds: Array<Cmd> = []
      if (
        event._tag === "MessageUpserted" &&
        isMain(event) &&
        event.message.conversationId === open &&
        !sameId(event.message.authorId, model.store.me?.person.id)
      ) {
        const read = readOpen(model)
        model = read.model
        cmds.push(...read.cmds)
      }
      if (event._tag === "MemberChanged") {
        // Conversation members aren't in the event: reload the Group's loaded rooms so names and counts catch up.
        const rooms = model.store.groups[event.member.groupId]?.rooms ?? []
        for (const r of rooms) {
          if (model.store.conversations[r.room.conversationId]) {
            cmds.push(C.OpenConversation.make({ conversationId: r.room.conversationId }))
          }
        }
      }
      const ack = ackFor(event, model.store)
      if (ack) {
        const q = queueAcks(model, [ack])
        model = q.model
        cmds.push(...q.cmds)
      }
      if (event._tag === "Typing") {
        const token = model.store.typing[event.conversationId]?.[event.memberId] ?? 0
        cmds.push(C.ExpireTyping.make({ conversationId: event.conversationId, memberId: event.memberId, token }))
      }
      const p = withPhotos(model)
      return $.set(p.model).run(...cmds, ...p.cmds)
    },
    ChangedListFilter: ($, { value }) => $.evolve({ ui: (u) => ({ ...u, listFilter: value }) }),
    StartedListDrag: ($) => $.evolve({ ui: (u) => ({ ...u, dragging: true }) }),
    DraggedListEdge: ($, { width }) => {
      const w = Math.round(Math.min(480, Math.max(260, width)))
      return $.model.ui.dragging || width !== $.model.ui.listWidth
        ? $.evolve({ ui: (u) => ({ ...u, listWidth: w }) }).run(
            ...($.model.ui.dragging ? [] : [C.SaveListWidth.make({ width: w })]),
          )
        : $.model
    },
    EndedListDrag: ($) =>
      $.evolve({ ui: (u) => ({ ...u, dragging: false }) }).run(C.SaveListWidth.make({ width: $.model.ui.listWidth })),
    StartedThreadDrag: ($, { x }) =>
      $.evolve({ ui: (u) => ({ ...u, threadDrag: { x, width: fitThreadWidth($.model, u.threadWidth) } }) }),
    DraggedThreadEdge: ($, { x }) => {
      const d = $.model.ui.threadDrag
      const width = d && fitThreadWidth($.model, d.width + d.x - x)
      return width ? $.evolve({ ui: (u) => ({ ...u, threadWidth: width }) }) : $.model
    },
    NudgedThreadEdge: ($, { by }) => {
      const shown = fitThreadWidth($.model, $.model.ui.threadWidth)
      const width = fitThreadWidth($.model, shown + by)
      // At the cap nothing moves: keep the remembered (wider) width.
      return width === shown
        ? $.model
        : $.evolve({ ui: (u) => ({ ...u, threadWidth: width }) }).run(C.SaveThreadWidth.make({ width }))
    },
    EndedThreadDrag: ($) =>
      $.evolve({ ui: (u) => ({ ...u, threadDrag: null }) }).run(
        C.SaveThreadWidth.make({ width: $.model.ui.threadWidth }),
      ),
    PressedEscape: ($) => {
      const u = $.model.ui
      if (u.fullEditor) return $.evolve({ ui: { ...u, fullEditor: null } })
      if (u.sheet) return $.evolve({ ui: { ...u, sheet: null } })
      if (u.menuFor) return $.evolve({ ui: { ...u, menuFor: null } })
      if (u.groupMenu) return $.evolve({ ui: { ...u, groupMenu: false } })
      if (u.editing) return $.evolve({ ui: { ...u, editing: null } })
      if (u.threadRename !== null) return $.evolve({ ui: { ...u, threadRename: null } })
      if (u.threadRootId) return $.evolve({ ui: { ...u, threadRootId: null } })
      return $.model
    },
    Failed: ($, { reason, busy }) => {
      const t = withToast(busy ? done($.model, busy) : $.model, reason)
      return $.set(t.model).run(...t.cmds)
    },
    FailedLoad: ($, { id }) => $.evolve({ ui: (u) => ({ ...u, missing: id }) }),
    ClearedToast: ($, { id }) =>
      $.model.ui.toast?.id === id ? $.evolve({ ui: (u) => ({ ...u, toast: null }) }) : $.model,
    ClickedDismissToast: ($) => $.evolve({ ui: (u) => ({ ...u, toast: null }) }),
    Ignored: ($) => $.model,
    Navigated: ($) => $.model,

    // ---- groups ---------------------------------------------------------------------
    LoadedGroup: ($, { view }) => {
      let model: ModelT = {
        ...$.model,
        store: { ...$.model.store, groups: { ...$.model.store.groups, [view.group.id]: view } },
      }
      const route = model.route
      const cmds: Array<Cmd> = []
      if ((route._tag === "Group" || route._tag === "Room") && route.params.groupId === view.group.id) {
        if (route._tag === "Room" && !view.rooms.some((r) => r.room.id === route.params.roomId)) {
          cmds.push(go(Nav.Group.replace({ params: { groupId: view.group.id } })))
        }
        const open = openConversationId(model)
        if (open) {
          if (!model.store.messages[open]) cmds.push(C.OpenConversation.make({ conversationId: open }))
          const read = readOpen(model)
          model = read.model
          cmds.push(...read.cmds)
        }
      }
      const p = withPhotos(model)
      return $.set(p.model).run(...cmds, ...p.cmds)
    },
    ToggledGroupMenu: ($) => $.evolve({ ui: (u) => ({ ...u, groupMenu: !u.groupMenu }) }),
    ToggledSection: ($, { sectionId }) =>
      $.evolve({
        ui: (u) => ({
          ...u,
          collapsedSections: u.collapsedSections.includes(sectionId)
            ? u.collapsedSections.filter((s) => s !== sectionId)
            : [...u.collapsedSections, sectionId],
        }),
      }),
    ClickedInvite: ($, { groupId }) =>
      $.evolve({ ui: (u) => ({ ...u, groupMenu: false, sheet: Sheet.Invite({ invite: null }) }) }).run(
        C.CreateInvite.make({ groupId }),
      ),
    CreatedInvite: ($, { invite }) =>
      $.model.ui.sheet?._tag === "Invite"
        ? $.evolve({ ui: (u) => ({ ...u, copied: false, sheet: Sheet.Invite({ invite }) }) })
        : $.model,
    ClickedAddRoom: ($, { groupId }) =>
      $.evolve({ ui: (u) => ({ ...u, groupMenu: false, sheet: Sheet.AddRoom({ groupId, name: "", sectionId: "" }) }) }),
    ChangedRoomField: ($, { field, value }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "AddRoom") return $.model
      const v = field === "name" ? roomNameInput(value) : value
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, [field]: v } }) })
    },
    SubmittedRoom: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "AddRoom" || !isRoomName(sheet.name)) return $.model
      const r = once(
        $.model,
        Busy.createRoom,
        C.CreateRoom.make({ groupId: sheet.groupId, name: sheet.name, sectionId: sheet.sectionId || null }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    CreatedRoom: ($, { room }) =>
      $.set(done($.model, Busy.createRoom))
        .evolve({ ui: (u) => ({ ...u, sheet: null }) })
        .run(go(Nav.Room.push({ params: { groupId: room.groupId, roomId: room.id } }))),
    ClickedAddBot: ($, { groupId }) =>
      $.evolve({ ui: (u) => ({ ...u, groupMenu: false, sheet: Sheet.AddBot({ groupId }) }) }).run(C.LoadMePage.make()),
    ClickedAddBotTo: ($, { groupId, botId }) => {
      const name = $.model.store.bots.find((b) => b.bot.id === botId)?.bot.displayName ?? "Bot"
      return $.run(C.AddBotToGroup.make({ groupId, botId, name }))
    },
    AddedBot: ($, { name }) => {
      const t = withToast({ ...$.model, ui: { ...$.model.ui, sheet: null } }, `${name} joined the Group`)
      return $.set(t.model).run(...t.cmds)
    },
    ClickedGroupSettings: ($, { groupId }) => {
      const name = $.model.store.groups[groupId]?.group.name ?? ""
      return $.evolve({
        ui: (u) => ({
          ...u,
          groupMenu: false,
          sheet: Sheet.GroupSettings({ groupId, name, members: null, error: null }),
        }),
      }).run(C.LoadMembers.make({ groupId }))
    },
    LoadedMembers: ($, { groupId, members }) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "GroupSettings" && sheet.groupId === groupId
        ? $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, members } }) })
        : $.model
    },
    ChangedGroupName: ($, { value }) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "GroupSettings"
        ? $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, name: value } }) })
        : $.model
    },
    SubmittedGroupName: ($) => {
      const sheet = $.model.ui.sheet
      const name = sheet?._tag === "GroupSettings" ? sheet.name.trim() : ""
      if (sheet?._tag !== "GroupSettings" || !canEditGroup($.model, sheet.groupId) || name === "" || name.length > 80)
        return $.model
      const r = once(
        { ...$.model, ui: { ...$.model.ui, sheet: { ...sheet, error: null } } },
        Busy.saveGroup,
        C.UpdateGroup.make({ groupId: sheet.groupId, name }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    PickedGroupPhoto: ($, { files: [file] }) => {
      const sheet = $.model.ui.sheet
      if (!file || sheet?._tag !== "GroupSettings" || !canEditGroup($.model, sheet.groupId)) return $.model
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, error: null } }) }).run(
        C.SetGroupPhoto.make({ groupId: sheet.groupId, file }),
      )
    },
    ClickedRemovePhoto: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings" || !canEditGroup($.model, sheet.groupId)) return $.model
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, error: null } }) }).run(
        C.SetGroupPhoto.make({ groupId: sheet.groupId, file: null }),
      )
    },
    SavedGroup: ($, { group }) => {
      // Only a name save resets the field; a photo save's reply keeps an edit not saved yet.
      const renamed = $.model.ui.busy.includes(Busy.saveGroup)
      let model = done($.model, Busy.saveGroup)
      const view = model.store.groups[group.id]
      if (view) {
        const event = {
          _tag: "GroupChanged",
          group,
          sections: view.sections,
          rooms: view.rooms.map((r) => r.room),
        } as const
        model = { ...model, store: applyLive(model.store, event, { openConversationId: openConversationId(model) }) }
      }
      const sheet = model.ui.sheet
      if (sheet?._tag === "GroupSettings" && sheet.groupId === group.id)
        model = {
          ...model,
          ui: { ...model.ui, sheet: { ...sheet, name: renamed ? group.name : sheet.name, error: null } },
        }
      const p = withPhotos(model)
      return $.set(p.model).run(...p.cmds)
    },
    FailedGroupSettings: ($, { reason }) => {
      const model = done($.model, Busy.saveGroup)
      const sheet = model.ui.sheet
      return $.set(
        sheet?._tag === "GroupSettings" ? { ...model, ui: { ...model.ui, sheet: { ...sheet, error: reason } } } : model,
      )
    },
    LoadedGroupPhoto: ($, { key, url }) => $.evolve({ ui: (u) => ({ ...u, photos: { ...u.photos, [key]: url } }) }),
    ClickedLeave: ($, { groupId }) =>
      $.evolve({ ui: (u) => ({ ...u, groupMenu: false }) }).run(C.Leave.make({ groupId })),
    LeftGroup: ($) => $.run(go(Nav.Home.push())),
    ClosedSheet: ($) => $.evolve({ ui: (u) => ({ ...u, sheet: null }) }),

    // ---- conversation -----------------------------------------------------------------
    LoadedConversation: ($, { view, messages }) => {
      const l = loadedConversation($.model, view, messages)
      return $.set(l.model).run(...l.cmds)
    },
    Preloaded: ($, { loaded }) => {
      const model: ModelT = { ...$.model, ui: { ...$.model.ui, preloading: Math.max(0, $.model.ui.preloading - 1) } }
      const l = loaded ? loadedConversation(model, loaded.view, loaded.messages) : { model, cmds: [] }
      const p = startPreloads(l.model)
      return $.set(p.model).run(...l.cmds, ...p.cmds)
    },
    LoadedOlder: ($, { conversationId, messages }) => {
      const list = $.model.store.messages[conversationId] ?? []
      const merged = [...messages.filter((m) => !list.some((x) => x.id === m.id)), ...list].sort(
        (a, b) => a.seq - b.seq,
      )
      let model: ModelT = {
        ...$.model,
        store: { ...$.model.store, messages: { ...$.model.store.messages, [conversationId]: merged } },
      }
      const u = model.ui.unread
      // An empty page means there's nothing older: stop looking.
      if (u?.conversationId === conversationId)
        model = withUnread(model, { ...u, loading: false, pages: messages.length ? u.pages : UNREAD_PAGES })
      const s = settleUnread(model)
      return $.set(s.model).run(...s.cmds)
    },
    LoadedThread: ($, { root, replies }) => {
      // Live replies that arrived while the thread loaded aren't in the answer; keep them.
      const live = ($.model.store.threads[root.id] ?? []).filter((m) => !replies.some((r) => r.id === m.id))
      const unknown = unknownApprovals($.model.store, replies)
      return $.evolve({
        store: (s) => ({
          ...s,
          threads: { ...s.threads, [root.id]: live.reduce(upsertMessage, replies) },
          messages: s.messages[root.conversationId]
            ? { ...s.messages, [root.conversationId]: upsertMessage(s.messages[root.conversationId]!, root) }
            : s.messages,
        }),
      }).run(...(unknown.length ? [C.LoadApprovals.make({ ids: unknown })] : []))
    },
    ChangedDraft: ($, { key, value }) => {
      const model = changeDraft($.model, key, value)
      const target = draftTarget(model, key)
      if (!target || value === "" || model.ui.typingSent.includes(target.conversationId)) return $.set(model)
      return $.set({ ...model, ui: { ...model.ui, typingSent: [...model.ui.typingSent, target.conversationId] } }).run(
        C.SendTyping.make({ conversationId: target.conversationId }),
      )
    },
    CooledTyping: ($, { conversationId }) =>
      $.evolve({ ui: (u) => ({ ...u, typingSent: u.typingSent.filter((c) => c !== conversationId) }) }),
    PressedComposerKey: ($, { key, draftKey }) => {
      const target = draftTarget($.model, draftKey)
      const q = mentionQuery($.model.ui.drafts[draftKey] ?? "")
      if (!target || !q) return $.model
      const list = mentionCandidates(
        mentionMembers($.model, target.conversationId),
        q.query,
        $.model.store.me?.person.id ?? null,
      )
      if (list.length === 0) return $.model
      const i = $.model.ui.mentionIndex
      if (key === "ArrowDown") return $.evolve({ ui: (u) => ({ ...u, mentionIndex: (i + 1) % list.length }) })
      if (key === "ArrowUp")
        return $.evolve({ ui: (u) => ({ ...u, mentionIndex: (i - 1 + list.length) % list.length }) })
      const picked = list[Math.min(i, list.length - 1)]!
      return $.set(
        changeDraft($.model, draftKey, applyMention($.model.ui.drafts[draftKey] ?? "", q.start, picked.handle)),
      )
    },
    PickedMention: ($, { draftKey, handle }) => {
      const draft = $.model.ui.drafts[draftKey] ?? ""
      const q = mentionQuery(draft)
      return q ? $.set(changeDraft($.model, draftKey, applyMention(draft, q.start, handle))) : $.model
    },
    SelectedDraft: ($, { key, start, end, x, y }) =>
      $.evolve({ ui: (u) => ({ ...u, selection: { key, start, end, x, y } }) }),
    ClickedFormat: ($, { key, format }) => {
      const draft = $.model.ui.drafts[key] ?? ""
      const at = $.model.ui.selection
      const sel = at?.key === key ? at : { start: draft.length, end: draft.length, x: 0, y: 0 }
      const r = applyFormat(draft, sel, format)
      const model = changeDraft($.model, key, r.text)
      return $.set({ ...model, ui: { ...model.ui, selection: { ...sel, key, ...r.sel } } })
    },
    ToggledFullEditor: ($, { key }) =>
      $.evolve({ ui: (u) => ({ ...u, fullEditor: u.fullEditor === key ? null : key }) }),
    SubmittedDraft: ($, { draftKey }) => {
      const target = draftTarget($.model, draftKey)
      if (!target) return $.model
      const r = submitDraft($.model, draftKey, target)
      return r.send
        ? $.set({ ...r.model, ui: { ...r.model.ui, selection: null, fullEditor: null } }).run(C.Send.make(r.send))
        : $.model
    },
    ToggledAlsoSend: ($) => $.evolve({ ui: (u) => ({ ...u, alsoSendToRoom: !u.alsoSendToRoom }) }),
    Sent: ($, { clientId, message }) => {
      const model = sendSucceeded($.model, clientId, message)
      const kind = model.store.conversations[message.conversationId]?.conversation.kind
      // A Bot answers in a thread under my message: open it so the reply streams in view.
      const opens =
        message.threadRootId === null &&
        message.conversationId === openConversationId(model) &&
        (kind === "bot-chat" || mentionsBot(model.store, message))
      if (!opens) return $.set(model)
      return $.set({
        ...model,
        store: { ...model.store, threads: { [message.id]: [], ...model.store.threads } },
        ui: { ...model.ui, threadRootId: message.id, menuFor: null, alsoSendToRoom: false },
      }).run(C.OpenThread.make({ rootId: message.id }))
    },
    FailedSend: ($, { clientId, reason }) => {
      const t = withToast(sendFailed($.model, clientId), reason)
      return $.set(t.model).run(...t.cmds)
    },
    ClickedRetry: ($, { clientId }) => {
      const r = retrySend($.model, clientId)
      return r.send ? $.set(r.model).run(C.Send.make(r.send)) : $.model
    },
    Upserted: ($, { message }) =>
      $.evolve({
        store: (s) =>
          applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: openConversationId($.model) }),
      }),
    ClickedOpenThread: ($, { rootId }) =>
      $.evolve({
        ui: (u) => ({ ...u, threadRootId: rootId, threadRename: null, menuFor: null, alsoSendToRoom: false }),
      }).run(C.OpenThread.make({ rootId })),
    ClickedCloseThread: ($) => $.evolve({ ui: (u) => ({ ...u, threadRootId: null, threadRename: null }) }),
    ClickedRenameThread: ($) => {
      const root = rootOf($.model)
      return root
        ? $.evolve({ ui: (u) => ({ ...u, threadRename: threadName(root) }) }).run(C.FocusThreadName.make())
        : $.model
    },
    ChangedThreadTitle: ($, { value }) => $.evolve({ ui: (u) => ({ ...u, threadRename: value }) }),
    SubmittedThreadTitle: ($) => {
      const root = rootOf($.model)
      const title = $.model.ui.threadRename?.trim() ?? ""
      if (!root || title.length > 120) return $.model
      return $.evolve({ ui: (u) => ({ ...u, threadRename: null }) }).run(
        C.RenameThread.make({ rootId: root.id, title: title || null }),
      )
    },
    ClickedNewThread: ($) => $.evolve({ ui: (u) => ({ ...u, threadRootId: null }) }).run(C.FocusComposer.make()),
    ToggledMessageMenu: ($, { messageId }) => {
      if ($.model.ui.menuFor === messageId) return $.evolve({ ui: (u) => ({ ...u, menuFor: null, readBy: null }) })
      const r = openMenu($.model, messageId)
      return $.set(r.model).run(...r.cmds)
    },
    OpenedMessageMenu: ($, { messageId }) => {
      if ($.model.ui.menuFor === messageId) return $.model
      const r = openMenu($.model, messageId)
      return $.set(r.model).run(...r.cmds)
    },
    LoadedReadBy: ($, { messageId, receipts }) =>
      $.model.ui.readBy?.messageId === messageId
        ? $.evolve({ ui: (u) => ({ ...u, readBy: u.readBy && { ...u.readBy, list: receipts } }) })
        : $.model,
    ToggledReadBy: ($) =>
      $.evolve({ ui: (u) => ({ ...u, readBy: u.readBy && { ...u.readBy, open: !u.readBy.open } }) }),
    ClickedEdit: ($, { messageId }) => {
      const m = Object.values($.model.store.messages)
        .concat(Object.values($.model.store.threads))
        .flat()
        .find((x) => x.id === messageId)
      return m ? $.evolve({ ui: (u) => ({ ...u, menuFor: null, editing: { messageId, body: m.body } }) }) : $.model
    },
    ChangedEdit: ($, { body }) =>
      $.evolve({ ui: (u) => ({ ...u, editing: u.editing ? { ...u.editing, body } : null }) }),
    SubmittedEdit: ($) => {
      const e = $.model.ui.editing
      if (!e || e.body.trim() === "" || overLimit(e.body)) return $.model
      return $.evolve({ ui: (u) => ({ ...u, editing: null }) }).run(
        C.Edit.make({ messageId: e.messageId, body: e.body.trim() }),
      )
    },
    CancelledEdit: ($) => $.evolve({ ui: (u) => ({ ...u, editing: null }) }),
    FailedEdit: ($, { messageId, body, reason }) => {
      const t = withToast({ ...$.model, ui: { ...$.model.ui, editing: { messageId, body } } }, reason)
      return $.set(t.model).run(...t.cmds)
    },
    ClickedDelete: ($, { messageId }) =>
      $.evolve({ ui: (u) => ({ ...u, menuFor: null }) }).run(C.Delete.make({ messageId })),
    ClickedReact: ($, { messageId, emoji, on }) =>
      $.evolve({ ui: (u) => ({ ...u, menuFor: null }) }).run(C.React.make({ messageId, emoji, on })),
    ExpiredTyping: ($, { conversationId, memberId, token }) =>
      $.evolve({ store: (s) => expireTyping(s, conversationId, memberId, token) }),
    ClickedOpenChat: ($, { personId }) => $.run(C.OpenChat.make({ personId })),
    ClickedOpenBotChat: ($, { botId }) => $.run(C.OpenBotChat.make({ botId })),
    OpenedConversation: ($, { conversationId }) =>
      $.set(done($.model, Busy.createBot))
        .evolve({ ui: (u) => ({ ...u, newQuery: "", newResults: [], newPicked: [] }) })
        .run(go(Nav.Conversation.push({ params: { conversationId } }))),

    // ---- bots and approvals ---------------------------------------------------------------
    ClickedDecide: ($, { approvalId, decision }) => {
      const r = once($.model, Busy.decide(approvalId), C.Decide.make({ approvalId, decision }))
      return $.set(r.model).run(...r.cmds)
    },
    Decided: ($, { approval }) =>
      $.set(done($.model, Busy.decide(approval.id))).evolve({
        store: (s) => ({ ...s, approvals: { ...s.approvals, [approval.id]: approval } }),
      }),
    LoadedApprovals: ($, { approvals }) =>
      $.evolve({
        store: (s) => ({ ...s, approvals: { ...Object.fromEntries(approvals.map((a) => [a.id, a])), ...s.approvals } }),
      }),
    ClickedStop: ($, { botId, turnId }) => {
      const r = once($.model, Busy.stop(turnId), C.StopBot.make({ botId, turnId }))
      return $.set(r.model).run(...r.cmds)
    },
    Stopped: ($, { turnId }) => $.set(done($.model, Busy.stop(turnId))),
    ClickedReview: ($, { approvalId }) => $.run(C.ScrollTo.make({ elementId: `approval-${approvalId}` })),

    // ---- inbox -----------------------------------------------------------------------
    LoadedInbox: ($, { items }) => $.evolve({ store: (s) => ({ ...s, inbox: items }) }),
    ClickedInboxItem: ($, { id }) => {
      const item = $.model.store.inbox.find((i) => i.id === id)
      if (!item?.conversationId) return $.model
      return $.evolve({
        store: (s) => ({ ...s, inbox: s.inbox.map((i) => (i.id === id ? { ...i, readAt: i.readAt ?? 1 } : i)) }),
      }).run(
        C.MarkInboxRead.make({ ids: [id] }),
        go(Nav.Conversation.push({ params: { conversationId: item.conversationId } })),
      )
    },
    ClickedMarkAllRead: ($) => {
      const ids = $.model.store.inbox.filter((i) => i.readAt === null).map((i) => i.id)
      return ids.length === 0 ? $.model : $.run(C.MarkInboxRead.make({ ids }))
    },

    // ---- me ----------------------------------------------------------------------------
    ChangedStatusField: ($, { field, value }) =>
      $.evolve({ ui: (u) => ({ ...u, status: { ...u.status, [field]: value } }) }),
    ChangedClearAfter: ($, { value }) =>
      $.evolve({ ui: (u) => ({ ...u, status: { ...u.status, clearAfter: value } }) }),
    SubmittedStatus: ($) => {
      const s = $.model.ui.status
      return $.run(C.SetStatus.make({ ...s, dnd: $.model.store.me?.status.dnd ?? false, clear: false }))
    },
    ClickedClearStatus: ($) =>
      $.evolve({ ui: (u) => ({ ...u, status: { emoji: "", text: "", clearAfter: "never" } }) }).run(
        C.SetStatus.make({
          emoji: "",
          text: "",
          clearAfter: "never",
          dnd: $.model.store.me?.status.dnd ?? false,
          clear: true,
        }),
      ),
    ToggledDnd: ($) => {
      const me = $.model.store.me
      const custom = me?.status.custom
      return $.run(
        C.SetStatus.make({
          emoji: custom?.emoji ?? "",
          text: custom?.text ?? "",
          clearAfter: "never",
          dnd: !(me?.status.dnd ?? false),
          clear: !custom,
        }),
      )
    },
    SavedStatus: ($, { status }) => {
      const me = $.model.store.me
      const t = withToast(
        {
          ...$.model,
          store: { ...$.model.store, me: me ? { ...me, status } : me },
          ui: { ...$.model.ui, status: { emoji: "", text: "", clearAfter: "never" } },
        },
        "Status updated",
      )
      return $.set(t.model).run(...t.cmds)
    },
    ChangedTheme: ($, { theme }) => $.evolve({ ui: (u) => ({ ...u, theme }) }).run(C.ApplyTheme.make({ theme })),
    LoadedMePage: ($, { connectors, bots }) => {
      const b = $.model.ui.bot
      const connectorId = b.connectorId || connectors[0]?.id || ""
      const needProjects = connectorId !== "" && !$.model.store.projects[connectorId]
      return $.evolve({
        store: (s) => ({
          ...s,
          connectors,
          bots,
          botStatus: { ...s.botStatus, ...Object.fromEntries(bots.map((x) => [x.bot.id, x.status])) },
        }),
        ui: (u) => ({
          ...u,
          bot: { ...u.bot, connectorId },
          // The link was used: the new computer is in the list, so the command can go.
          link: connectors.some((c) => !$.model.store.connectors.some((k) => k.id === c.id)) ? null : u.link,
        }),
      }).run(...(needProjects ? [C.LoadProjects.make({ connectorId })] : []))
    },
    ClickedConnect: ($) => $.evolve({ ui: (u) => ({ ...u, copied: false }) }).run(C.CreateLink.make()),
    CreatedLink: ($, { link }) =>
      $.evolve({ ui: (u) => ({ ...u, link, copied: false, linkExpired: false }) }).run(
        C.ExpireLink.make({ code: link.code, expiresAt: link.expiresAt }),
      ),
    ExpiredLink: ($, { code }) =>
      $.model.ui.link?.code === code ? $.evolve({ ui: (u) => ({ ...u, linkExpired: true }) }) : $.model,
    ResetCopied: ($) => $.evolve({ ui: (u) => ({ ...u, copied: false }) }),
    ClickedCopy: ($, { text }) => $.run(C.CopyText.make({ text })),
    Copied: ($) => {
      const t = withToast({ ...$.model, ui: { ...$.model.ui, copied: true } }, "Copied")
      return $.set(t.model).run(...t.cmds, C.ResetCopied.make())
    },
    ClickedRevoke: ($, { connectorId }) => {
      const name = $.model.store.connectors.find((c) => c.id === connectorId)?.name ?? "this computer"
      return $.evolve({ ui: (u) => ({ ...u, sheet: Sheet.ConfirmRevoke({ connectorId, name }) }) })
    },
    ConfirmedRevoke: ($, { connectorId }) =>
      $.evolve({ ui: (u) => ({ ...u, sheet: null }) }).run(C.Revoke.make({ connectorId })),
    TickedConnectors: ($) => $.run(C.LoadMePage.make()),
    Revoked: ($) => $.run(C.LoadMePage.make()),
    ClickedBotSettings: ($, { botId }) => {
      const bot = $.model.store.bots.find((b) => b.bot.id === botId)?.bot
      if (!bot) return $.model
      return $.evolve({
        ui: (u) => ({ ...u, sheet: Sheet.BotSettings({ botId, displayName: bot.displayName, replyIn: bot.replyIn }) }),
      }).run(C.LoadRules.make({ botId }))
    },
    ChangedBotSetting: ($, { field, value }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "BotSettings") return $.model
      return $.evolve({
        ui: (u) => ({
          ...u,
          sheet: field === "replyIn" ? { ...sheet, replyIn: replyInValue(value) } : { ...sheet, displayName: value },
        }),
      })
    },
    SubmittedBotSettings: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "BotSettings" || sheet.displayName.trim() === "") return $.model
      return $.run(
        C.UpdateBot.make({ botId: sheet.botId, displayName: sheet.displayName.trim(), replyIn: sheet.replyIn }),
      )
    },
    SavedBot: ($) => {
      const t = withToast({ ...$.model, ui: { ...$.model.ui, sheet: null } }, "Bot saved")
      return $.set(t.model).run(...t.cmds, C.LoadMePage.make())
    },
    DeletedBot: ($) => {
      const t = withToast({ ...$.model, ui: { ...$.model.ui, sheet: null } }, "Bot deleted")
      return $.set(t.model).run(...t.cmds, C.LoadMePage.make())
    },
    LoadedRules: ($, { botId, rules }) => $.evolve({ store: (s) => ({ ...s, rules: { ...s.rules, [botId]: rules } }) }),
    ClickedRemoveRule: ($, { botId, ruleId }) => $.run(C.RemoveRule.make({ botId, ruleId })),
    ClickedDeleteBot: ($, { botId }) => $.run(C.DeleteBot.make({ botId })),

    // ---- new ---------------------------------------------------------------------------
    ChangedNewKind: ($, { kind }) => $.evolve({ ui: (u) => ({ ...u, newKind: kind, newPicked: [] }) }),
    ChangedNewQuery: ($, { value }) =>
      value.trim().length >= 2
        ? $.evolve({ ui: (u) => ({ ...u, newQuery: value }) }).run(C.SearchPeople.make({ query: value.trim() }))
        : $.evolve({ ui: (u) => ({ ...u, newQuery: value, newResults: [] }) }),
    LoadedPeople: ($, { query, people }) =>
      query === $.model.ui.newQuery.trim() ? $.evolve({ ui: (u) => ({ ...u, newResults: people }) }) : $.model,
    ToggledPick: ($, { person }) => {
      if ($.model.ui.newKind === "chat") return $.run(C.OpenChat.make({ personId: person.person.id }))
      return $.evolve({
        ui: (u) => ({
          ...u,
          newPicked: u.newPicked.some((p) => p.person.id === person.person.id)
            ? u.newPicked.filter((p) => p.person.id !== person.person.id)
            : [...u.newPicked, person],
        }),
      })
    },
    ChangedNewGroupName: ($, { value }) => $.evolve({ ui: (u) => ({ ...u, newGroupName: value }) }),
    ChangedNewRoomName: ($, { value }) => $.evolve({ ui: (u) => ({ ...u, newRoomName: roomNameInput(value) }) }),
    SubmittedGroup: ($) => {
      const u = $.model.ui
      const name = u.newGroupName.trim()
      if (name === "") return $.model
      const create = C.CreateGroup.make({
        name,
        firstRoomName: isRoomName(u.newRoomName) ? u.newRoomName : "general",
        memberIds: u.newPicked.map((p) => p.person.id),
      })
      const r = once($.model, Busy.createGroup, create)
      return $.set(r.model).run(...r.cmds)
    },
    OpenedGroup: ($, { groupId }) =>
      $.set(done($.model, Busy.createGroup, Busy.join))
        .evolve({
          ui: (u) => ({ ...u, newGroupName: "", newRoomName: "general", newPicked: [], newQuery: "", newResults: [] }),
        })
        .run(go(Nav.Group.push({ params: { groupId } }))),
    ChangedBotField: ($, { field, value }) => {
      const v = field === "handle" ? botHandleInput(value) : value
      const next = $.evolve({
        ui: (u) => ({
          ...u,
          bot:
            field === "replyIn"
              ? { ...u.bot, replyIn: replyInValue(v) }
              : { ...u.bot, [field]: v, ...(field === "connectorId" ? { projectId: "" } : {}) },
        }),
      })
      return field === "connectorId" && v !== "" ? next.run(C.LoadProjects.make({ connectorId: v })) : next
    },
    LoadedProjects: ($, { connectorId, projects }) =>
      $.evolve({ store: (s) => ({ ...s, projects: { ...s.projects, [connectorId]: projects } }) }),
    SubmittedBot: ($) => {
      const b = $.model.ui.bot
      const projectId = b.projectId || $.model.store.projects[b.connectorId]?.[0]?.id || ""
      if (!b.connectorId || !projectId || !isBotHandle(b.handle) || b.displayName.trim() === "") {
        const t = withToast($.model, BOT_FORM_ERROR)
        return $.set(t.model).run(...t.cmds)
      }
      const r = once(
        $.model,
        Busy.createBot,
        C.CreateBot.make({
          connectorId: b.connectorId,
          projectId,
          handle: b.handle,
          displayName: b.displayName.trim(),
          replyIn: b.replyIn,
        }),
      )
      return $.set(r.model).run(...r.cmds)
    },

    // ---- join -----------------------------------------------------------------------------
    LoadedInvite: ($, { preview }) => $.evolve({ ui: (u) => ({ ...u, join: { preview, error: null } }) }),
    FailedInvite: ($, { reason }) => $.evolve({ ui: (u) => ({ ...u, join: { preview: null, error: reason } }) }),
    ClickedJoin: ($, { code }) => {
      const r = once($.model, Busy.join, C.Join.make({ code }))
      return $.set(r.model).run(...r.cmds)
    },
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => Message.ChangedRoute({ route })),
    HtmlSubscription.onMediaQuery("(max-width: 767px)", (mobile) => Message.ChangedViewport({ mobile })),
    HtmlSubscription.onWindow("resize", ({ width }) => Message.ResizedWindow({ width })),
    model.boot === "signed-in" &&
      Subscription.make(
        "live",
        Stream.unwrap(
          Effect.gen(function* () {
            const client = yield* NawahClient
            return client.live
          }),
        ).pipe(
          Stream.map((signal) => {
            switch (signal._tag) {
              case "Event":
                return Message.ReceivedEvent({ event: signal.event })
              case "Connected":
                return Message.Connected()
              case "Disconnected":
                return Message.Disconnected()
              case "Ended":
                return Message.EndedSession()
            }
          }),
        ),
      ),
    model.boot === "signed-in" &&
      model.connection === "online" &&
      Subscription.make(
        "heartbeat",
        Stream.tick("25 seconds").pipe(
          Stream.drop(1),
          Stream.map(() => Message.TickedHeartbeat()),
        ),
      ),
    // Input counts while offline too, so the first beat after a reconnect says active.
    ...(model.boot === "signed-in"
      ? [
          HtmlSubscription.onDocument("keydown", () => Message.Interacted(), { capture: true }),
          HtmlSubscription.onDocument("pointerup", () => Message.Interacted(), { capture: true }),
          HtmlSubscription.onWindow("focus", () => Message.Interacted()),
        ]
      : []),
    // No live event for a new computer: while a link is on screen, look for it every few seconds.
    model.boot === "signed-in" &&
      model.route._tag === "Me" &&
      model.ui.link !== null &&
      !model.ui.linkExpired &&
      Subscription.make(
        "connectors",
        Stream.tick("4 seconds").pipe(
          Stream.drop(1),
          Stream.map(() => Message.TickedConnectors()),
        ),
      ),
    HtmlSubscription.keySequences([{ key: "Escape", message: Message.PressedEscape(), whileTyping: true }]),
  ],
  view,
})

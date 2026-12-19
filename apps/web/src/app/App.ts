import {
  type Bot,
  type ConversationMembers,
  type LiveEvent,
  type Message as ChatMessageT,
  type Person,
  type Room,
  type Section,
  BOT_TEMPLATES,
  LevelCaps,
  MAX_POLL_OPTIONS,
  MAX_TODO_ITEMS,
  type Permission,
} from "@nawah/contracts"
import { dirOf, locale } from "@nawah/ui"
import { customTheme, NawahTheme, parseTheme } from "@nawah/ui/theme"
import { Effect, Option, Schema, Stream } from "effect"
import { Command, Component, Router, Subscription } from "effect/ui"
import { Html, HtmlCommand, HtmlFiles, HtmlSubscription } from "effect/ui/html"
import {
  ackFor,
  applyBootstrap,
  applyFormat,
  applyLive,
  chunks,
  directory,
  EMOJI_CATEGORIES,
  expireTyping,
  typingWhere,
  firstUnread,
  insertAt,
  loadThreadList,
  markConversationRead,
  markThreadReadLocal,
  setThreadSubscribed,
  messageReceipt,
  needsOlder,
  PRELOAD_CONCURRENCY,
  preloadTargets,
  pushRecent,
  UNREAD_PAGES,
  sameId,
  canDeleteAll,
  copyText,
  attachReduce,
  canVote,
  allowedAttachTabs,
  can,
  myGroupPermissions,
  myTopPosition,
  overwritesOf,
  removeBan,
  removeRole,
  rolesOf,
  setBans,
  setMember,
  setOverwrites,
  setRoles,
  upsertRole,
  withOverwriteState,
  lastEditable,
} from "@nawah/client"
import { type ConversationView as ConversationViewT, NawahClient } from "@nawah/client"
import {
  contactIds,
  dropContact,
  isContact,
  loadBlocked,
  loadContacts,
  personById,
  privacyRule,
  removeBlocked,
  setContact,
  setPrivacy,
  shownName,
  withExceptions,
  withoutException,
  ACTIVITY_PAGE,
  botActivityOf,
  mayRunOnMyComputer,
  modelKey,
  myRunnerOf,
  RUNTIME_MODES,
  recipeCapableConnectors,
  withActivity,
  withAnswered,
  withGrant,
  withGrants,
  withoutGrant,
  withRequests,
  withRunner,
} from "@nawah/client"
import {
  botFormError,
  botHandleInput,
  emptyStore,
  isBotHandle,
  isRoomName,
  ALBUM_IMAGE_TYPES,
  kindOfType,
  roomNameInput,
  signInErrors,
  signUpErrors,
  upsertMessage,
} from "@nawah/client"
import {
  applyMention,
  changeDraft,
  draftTarget,
  findMessage,
  mentionGuests,
  mentionMembers,
  mentionCandidates,
  mentionQuery,
  overLimit,
  retrySend,
  sendFailed,
  sendSucceeded,
  setReplyTo,
  submitDraft,
  threadKey,
} from "../features/conversation/update.ts"
import { canRemoveMember, memberRow, membersFit, openRoom } from "../features/conversation/members.ts"
import {
  activeSelection,
  paneWhere,
  selectedMessages,
  stillSelectable,
  toggleSelected,
} from "../features/conversation/select.ts"
import { photoKey } from "../features/group/photo.ts"
import { GroupNameRef, GroupTabRef, RoomNameRef, SectionNameRef } from "../features/group/settings.ts"
import { dropPosition, groupMentionRows, listedRoles, parseTarget, ROLE_ROW } from "../features/group/roles.ts"
import { view } from "../shell/view.ts"
import { AuthFieldRef } from "../features/auth/view.ts"
import { SIDEBAR_LOAD, THREADS_PAGE } from "../features/thread/update.ts"
import { chatModeOf } from "../features/bot/mode.ts"
import * as C from "./commands.ts"
import * as CC from "../features/content/commands.ts"
import {
  emptyAttach,
  forGallery,
  type Payload,
  payloadOf,
  pickAttach,
  releasedBy,
  submitContent,
  withinLimit,
} from "../features/content/attach.ts"
import { guestAccessValue, Message, replyInValue } from "./messages.ts"
import {
  type AuthField,
  type AuthForm as AuthFormT,
  Busy,
  emptyPassword,
  IDLE_TICKS,
  initialModel,
  initialUi,
  LocalePref,
  Model,
  Sheet,
  STORY_MS,
  STORY_SLIDES,
  Theme,
  type Model as ModelT,
  type Sheet as SheetT,
  type Attach as AttachT,
  type RunnerDraft,
} from "./model.ts"
import { iso, t } from "../i18n.ts"
import { AppRoute, Nav, settingsRoute } from "./route.ts"
import {
  answersOf,
  fitThreadWidth,
  lastActiveRoot,
  pickAnswer,
  runSetting,
  mentionsBot,
  openConversationId,
  rootOf,
  roomsShown,
  threadName,
  timeLabel,
  typeAnswer,
  unknownApprovals,
  unknownBotAuthor,
  whoOf,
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
    case "Settings":
    case "SettingsPage":
    case "Me": {
      const page = settingsRoute(route)?.page ?? null
      return [
        C.LoadMePage.make(),
        ...(page === "security" ? [C.LoadSessions.make(), C.LoadPrivacy.make()] : []),
        ...(page === "contacts" ? [C.LoadContacts.make()] : []),
        ...(page === "blocked" ? [C.LoadBlocked.make()] : []),
      ]
    }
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

/** The emoji picker opened from a message's menu goes with that menu. */
const closeReactPicker = (u: ModelT["ui"]): ModelT["ui"] =>
  u.emoji?.key.startsWith("react:") ? { ...u, emoji: null } : u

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
  const loadApprovals: Array<Cmd> = unknown.length ? [C.LoadApprovals.make({ ids: unknown })] : []
  // Someone else's Bot Chat: whether I run it on my computer decides its card and the state on its avatar.
  const chatBot = view.conversation.kind === "bot-chat" ? view.members.bots[0]?.bot : undefined
  if (chatBot && mayRunOnMyComputer(chatBot, base.store.me?.person.id) && base.store.runners[chatBot.id] === undefined)
    loadApprovals.push(C.LoadRunner.make({ botId: chatBot.id }))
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
  const p = withPhotos(acked.model)
  let model = p.model
  loadApprovals.push(...p.cmds)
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
  // Owner decision: opening a threads-mode Bot chat opens its last active thread, once per visit, on a phone too
  // (back shows the list); a "single" chat has no threads to open.
  const threadsMode = c.kind === "bot-chat" && chatModeOf(model, id) === "threads"
  if (model.ui.openLastThread && threadsMode && openConversationId(model) === id) {
    if (!model.store.threadLists[id])
      cmds.push(C.LoadThreads.make({ conversationId: id, closed: false, subscribed: false, limit: THREADS_PAGE }))
    const root = model.ui.threadRootId === null ? lastActiveRoot(messages) : null
    model = { ...model, ui: { ...model.ui, openLastThread: false, threadRootId: root?.id ?? model.ui.threadRootId } }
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

/** The Set a status draft, filled with my current status. */
const statusDraft = (model: ModelT): ModelT["ui"]["status"] => {
  const me = model.store.me
  const st = me ? (model.store.presence[me.person.id] ?? me.status) : null
  return { emoji: st?.custom?.emoji ?? "", text: st?.custom?.text ?? "", clearAfter: "never", dnd: st?.dnd ?? false }
}
/** Closes Set a status if it's open. */
const noStatusSheet = (sheet: ModelT["ui"]["sheet"]) => (sheet?._tag === "Status" ? null : sheet)

/** Forward's picker for `ids`; Groups not loaded yet are fetched so their Rooms show. */
const openForward = (model: ModelT, ids: ReadonlyArray<string>): { model: ModelT; cmds: Array<Cmd> } => ({
  model: { ...model, ui: { ...model.ui, menuFor: null, sheet: Sheet.Forward({ ids, query: "", hideSender: false }) } },
  cmds: model.store.home.flatMap((r) =>
    r.type === "group" && !model.store.groups[r.group.id] ? [C.OpenGroup.make({ groupId: r.group.id })] : [],
  ),
})

/** Sliding the held mic this far toward the line's start cancels the recording (Telegram). */
const MIC_CANCEL_PX = 120

/** Changes the open attach menu's state; nothing while it's closed. */
const withAttach = (model: ModelT, f: (a: AttachT) => AttachT): ModelT =>
  model.ui.attach ? { ...model, ui: { ...model.ui, attach: f(model.ui.attach) } } : model

/** Frees the picked files `before` held that `after` no longer does (closed menu, sent message, another tab). */
const freed = (before: ModelT, after: ModelT): Array<Cmd> => {
  const items = releasedBy(before, after)
  return items.length > 0 ? [CC.ReleaseFiles.make({ items: [...items] })] : []
}

/** Sends what the attach menu (or the mic) made from the composer under `draftKey`, and closes the menu. */
const sendAttach = <S extends { readonly model: ModelT; set: (m: ModelT) => any }>(
  $: S,
  draftKey: string,
  payload: Payload | null,
  model: ModelT = $.model,
) => {
  const target = draftTarget(model, draftKey)
  if (!payload || !target) return $.set(model)
  const r = submitContent(model, draftKey, target, payload)
  return $.set(r.model).run(CC.SendContent.make({ ...r.send, uploads: [...r.send.uploads] }), ...freed(model, r.model))
}

const withToast = (model: ModelT, text: string): { model: ModelT; cmds: Array<Cmd> } => {
  const id = (model.ui.toast?.id ?? 0) + 1
  return { model: { ...model, ui: { ...model.ui, toast: { id, text } } }, cmds: [C.ExpireToast.make({ id })] }
}

/** A Bot I can see: one of mine, or one in a loaded conversation. */
const botById = (model: ModelT, botId: string): Bot | undefined =>
  model.store.bots.find((b) => b.bot.id === botId)?.bot ??
  Object.values(model.store.conversations)
    .flatMap((c) => c.members.bots)
    .find((b) => b.bot.id === botId)?.bot

/** The fields `bots.update` always takes, as the Bot has them now. */
const botBase = (bot: Bot) => ({
  botId: bot.id,
  displayName: bot.displayName,
  replyIn: bot.replyIn,
  runtimeMode: bot.runtimeMode,
  model: bot.model,
})

/** One Access choice as the `bots.update` field it changes; null for a value no field takes. */
const accessPatch = (field: string, value: string): Partial<Bot> | null => {
  switch (field) {
    case "useAccess":
      return value === "owner" || value === "granted" || value === "members" ? { useAccess: value } : null
    case "chatAccess":
      return value === "owner" || value === "granted" || value === "everyone" ? { chatAccess: value } : null
    case "guestAccess":
      return value === "off" || value === "contacts" || value === "groups" || value === "everyone"
        ? { guestAccess: value }
        : null
    case "runsOn":
      return value === "owner" || value === "user-then-owner" || value === "user" ? { runsOn: value } : null
    case "paused":
      return { paused: value === "true" }
    case "levelCaps":
      return Option.match(Schema.decodeUnknownOption(Schema.fromJsonString(LevelCaps))(value), {
        onNone: () => null,
        onSome: (levelCaps) => ({ levelCaps }),
      })
    default:
      return null
  }
}

/** A computer's projects and models, unless they are loaded already. */
const loadComputer = (model: ModelT, connectorId: string): Array<Cmd> =>
  connectorId === ""
    ? []
    : [
        ...(model.store.projects[connectorId] ? [] : [C.LoadProjects.make({ connectorId })]),
        ...(model.store.models[connectorId] ? [] : [C.LoadModels.make({ connectorId })]),
      ]

/** Runs `cmd` unless the action `key` is already in flight (SPEC: one Group per click). */
/** A toast that stays until dismissed, with an Invite link button for the Group. */
const withInviteToast = (model: ModelT, text: string, invite: string): ModelT => ({
  ...model,
  ui: { ...model.ui, toast: { id: (model.ui.toast?.id ?? 0) + 1, text, invite } },
})

const once = (model: ModelT, key: string, cmd: Cmd): { model: ModelT; cmds: Array<Cmd> } =>
  model.ui.busy.includes(key)
    ? { model, cmds: [] }
    : { model: { ...model, ui: { ...model.ui, busy: [...model.ui.busy, key] } }, cmds: [cmd] }

const done = (model: ModelT, ...keys: ReadonlyArray<string>): ModelT => ({
  ...model,
  ui: { ...model.ui, busy: model.ui.busy.filter((k) => !keys.includes(k)) },
})

/** My saved person or Bot replaces its copies in the store, so every avatar shows the new photo. */
const withAccount = (model: ModelT, a: { readonly person: Person } | { readonly bot: Bot }): ModelT => {
  const swap = (m: ConversationMembers): ConversationMembers =>
    "person" in a
      ? { ...m, people: m.people.map((p) => (p.person.id === a.person.id ? { ...p, person: a.person } : p)) }
      : { ...m, bots: m.bots.map((b) => (b.bot.id === a.bot.id ? { ...b, bot: a.bot } : b)) }
  const s = model.store
  return {
    ...model,
    store: {
      ...s,
      me: s.me && "person" in a ? { ...s.me, person: a.person } : s.me,
      bots: "bot" in a ? s.bots.map((b) => (b.bot.id === a.bot.id ? { ...b, bot: a.bot } : b)) : s.bots,
      home: s.home.map((r) => (r.type === "conversation" ? { ...r, members: swap(r.members) } : r)),
      conversations: Object.fromEntries(
        Object.entries(s.conversations).map(([id, v]) => [id, { ...v, members: swap(v.members) }]),
      ),
    },
  }
}

/** Starts loading the Group, person and Bot photos on screen that the cache doesn't have yet. */
const withPhotos = (model: ModelT): { model: ModelT; cmds: Array<Cmd> } => {
  const s = model.store
  const groups = [
    ...s.home.flatMap((r) => (r.type === "group" ? [r.group] : [])),
    ...Object.values(s.groups).map((v) => v.group),
  ]
  const members = [
    ...s.home.flatMap((r) => (r.type === "conversation" ? [r.members] : [])),
    ...Object.values(s.conversations).map((v) => v.members),
    ...(model.ui.sheet?._tag === "GroupSettings" && model.ui.sheet.members ? [model.ui.sheet.members] : []),
  ]
  const accounts = [
    ...(s.me ? [s.me.person] : []),
    ...s.bots.map((b) => b.bot),
    ...members.flatMap((m) => [...m.people.map((p) => p.person), ...m.bots.map((b) => b.bot)]),
    // Inbox actors and mentions (the directory), and people in New.
    ...directory(s).values(),
    ...[...model.ui.newResults, ...model.ui.newPicked].map((p) => p.person),
  ]
  const photos = { ...model.ui.photos }
  const cmds: Array<Cmd> = []
  for (const [x, group] of [...groups.map((g) => [g, true] as const), ...accounts.map((a) => [a, false] as const)]) {
    const key = photoKey(x)
    if (key === null || key in photos) continue
    photos[key] = ""
    cmds.push(C.LoadPhoto.make({ id: x.id, group, key }))
  }
  return cmds.length ? { model: { ...model, ui: { ...model.ui, photos } }, cmds } : { model, cmds }
}

/** Owner and admins edit a Group's name and photo (the server checks too). */
const canEditGroup = (model: ModelT, groupId: string) => can(myGroupPermissions(model.store, groupId), "ManageGroup")

/** The attach panel's first tab where `draftKey` writes: Gallery, or the first one the room allows. */
const firstAttachTab = (model: ModelT, draftKey: string) => {
  const target = draftTarget(model, draftKey)
  return (target ? allowedAttachTabs(model.store, target.conversationId)[0] : undefined) ?? "gallery"
}

/** Rooms and Sections: ManageRooms in their Group. */
const canManageRooms = (model: ModelT, groupId: string) => can(myGroupPermissions(model.store, groupId), "ManageRooms")

type ScopeSheet = Extract<SheetT, { _tag: "RoomSettings" | "SectionSettings" }>

/** Group settings with `patch`, when it's the open sheet; else the model as it is. */
const patchGroupSheet = (model: ModelT, patch: Partial<GroupSheet>): ModelT => {
  const sheet = model.ui.sheet
  return sheet?._tag === "GroupSettings" ? { ...model, ui: { ...model.ui, sheet: { ...sheet, ...patch } } } : model
}

/** The role open on the Group settings' Roles tab. */
const openRole = (model: ModelT) => {
  const sheet = model.ui.sheet
  if (sheet?._tag !== "GroupSettings" || !sheet.role) return undefined
  return rolesOf(model.store, sheet.groupId).find((r) => r.id === sheet.role)
}

/** A role change shown at once, and the call that makes it (its answer, or a failure's reload, settles it). */
const changeRole = (
  model: ModelT,
  patch: {
    name?: string
    color?: string | null
    permissions?: ReadonlyArray<string>
    hoist?: boolean
    mentionable?: boolean
  },
): { model: ModelT; cmds: Array<Cmd> } => {
  const role = openRole(model)
  if (!role) return { model, cmds: [] }
  return {
    model: { ...model, store: upsertRole(model.store, { ...role, ...patch } as typeof role) },
    cmds: [C.UpdateRole.make({ groupId: role.groupId, roleId: role.id, ...patch })],
  }
}

/** A role dropped `by` rows from where it is: `roles.move` to the row it lands on (kept below my top role). */
const moveRoleBy = (model: ModelT, roleId: string, by: number): Array<Cmd> => {
  const sheet = model.ui.sheet
  if (sheet?._tag !== "GroupSettings") return []
  const list = listedRoles(model, sheet.groupId)
  const index = list.findIndex((r) => r.id === roleId)
  if (index < 0) return []
  const position = dropPosition(list, index, by, myTopPosition(model.store, sheet.groupId))
  return position === null ? [] : [C.MoveRole.make({ groupId: sheet.groupId, roleId, position })]
}

type GroupSheet = Extract<SheetT, { _tag: "GroupSettings" }>

/** Changes the open Group settings sheet, when I may edit that Group. */
const editGroupSheet = (model: ModelT, f: (s: GroupSheet) => GroupSheet): ModelT => {
  const s = model.ui.sheet
  return s?._tag === "GroupSettings" && canEditGroup(model, s.groupId)
    ? { ...model, ui: { ...model.ui, sheet: f(s) } }
    : model
}

/** A saved Section or room lands in the store as a GroupChanged would (the live event follows). */
const patchGroup = (
  model: ModelT,
  groupId: string,
  patch: { readonly sections?: ReadonlyArray<Section>; readonly rooms?: ReadonlyArray<Room> },
): ModelT => {
  const view = model.store.groups[groupId]
  if (!view) return model
  const event = {
    _tag: "GroupChanged",
    group: view.group,
    sections: patch.sections ?? view.sections,
    rooms: patch.rooms ?? view.rooms.map((r) => r.room),
  } as const
  return { ...model, store: applyLive(model.store, event, { openConversationId: openConversationId(model) }) }
}

/**
 * After a Group's rooms change: a Group route whose first room changed opens the new one, and a room
 * that's gone (deleted) falls back to its Group.
 */
const followRooms = (before: string | null, model: ModelT): Array<Cmd> => {
  const route = model.route
  if (route._tag === "Room") {
    const view = model.store.groups[route.params.groupId]
    return view && !view.rooms.some((r) => r.room.id === route.params.roomId)
      ? [go(Nav.Group.replace({ params: { groupId: route.params.groupId } }))]
      : []
  }
  const open = openConversationId(model)
  return route._tag === "Group" && open && open !== before && !model.store.messages[open]
    ? [C.OpenConversation.make({ conversationId: open })]
    : []
}

const signedOut = (model: ModelT): ModelT => ({
  ...model,
  boot: "signed-out",
  // Someone who just signed out has an account: the sign-in card, not the welcome story.
  auth: { ...model.auth, stage: "sign-in", step: 1, errors: {}, error: null, busy: false },
  connection: "connecting",
  store: emptyStore,
  ui: {
    ...initialUi(
      model.ui.sessionId,
      model.ui.theme,
      model.ui.listWidth,
      model.ui.threadWidth,
      model.ui.chatTheme,
      model.ui.locale,
      model.ui.listPinned,
    ),
    recentEmoji: model.ui.recentEmoji,
    wallpaperImage: model.ui.wallpaperImage,
  },
})

const isMain = (event: LiveEvent) =>
  event._tag === "MessageUpserted" && (event.message.threadRootId === null || event.message.alsoSentToRoom)

const heartbeat = (model: ModelT) =>
  C.Heartbeat.make({ clientId: model.ui.sessionId, idle: model.ui.quietTicks >= IDLE_TICKS })

const go = <C extends Command.Command<any, any>>(cmd: C) => Command.asNoop(cmd)

/** The welcome story plays until its last slide has run, unless held, paused or the system asks for less motion. */
/** A press held this long only pauses the story; shorter is a tap. */
const STORY_HOLD_MS = 250
/** How long the celebration after sign-up plays before the app shows. */
const CELEBRATION_MS = 2400

const storyPlays = ({ boot, auth: a }: ModelT) =>
  boot === "signed-out" &&
  a.stage === "welcome" &&
  (!a.paused || a.heldMs !== null) &&
  !a.still &&
  !(a.slide === STORY_SLIDES - 1 && a.elapsed >= STORY_MS)

type AuthErrors = AuthFormT["errors"]
/** Sign-up step 1 holds these; step 2 the rest. In screen order, so the first error is the first on screen. */
const STEP_1: ReadonlyArray<AuthField> = ["email", "password"]
const FIELD_ORDER: ReadonlyArray<AuthField> = ["email", "password", "displayName", "handle"]
const pick = (errors: AuthErrors, fields: ReadonlyArray<AuthField>): AuthErrors =>
  Object.fromEntries(fields.flatMap((f) => (errors[f] ? [[f, errors[f]]] : [])))
const without = (errors: AuthErrors, field: AuthField): AuthErrors => {
  const { [field]: _, ...rest } = errors
  return rest
}
const authErrors = (a: AuthFormT): AuthErrors => (a.stage === "sign-in" ? signInErrors(a) : signUpErrors(a))

/** Shows each error under its field, moves sign-up to the step of the first one and focuses it. */
const showAuthErrors = <S extends { evolve: (patch: { auth: AuthFormT }) => any }>(
  $: S,
  a: AuthFormT,
  errors: AuthErrors,
) => {
  const first = FIELD_ORDER.find((f) => errors[f] !== undefined) ?? "email"
  const step = STEP_1.includes(first) ? 1 : 2
  return $.evolve({ auth: { ...a, step, errors, error: null } }).run(
    HtmlCommand.focus(AuthFieldRef.at(first), () => Component.noop),
  )
}

export const App = Html.component({
  name: "App",
  props: Schema.Struct({
    route: AppRoute,
    sessionId: Schema.String,
    theme: Theme,
    locale: Schema.optionalKey(LocalePref),
    listWidth: Schema.Number,
    listPinned: Schema.optionalKey(Schema.Boolean),
    threadWidth: Schema.optionalKey(Schema.Number),
    chatTheme: Schema.optionalKey(NawahTheme),
    wallpaperImage: Schema.optionalKey(Schema.String),
    windowWidth: Schema.Number,
    mobile: Schema.Boolean,
    dark: Schema.optionalKey(Schema.Boolean),
    t3: Schema.Boolean,
    recentEmoji: Schema.optionalKey(Schema.Array(Schema.String)),
    membersOpen: Schema.optionalKey(Schema.Boolean),
  }),
  model: Model,
  message: Message,
}).make({
  init: ($) => {
    const model = initialModel($.props)
    return $.set({ ...model, ui: { ...model.ui, membersOpen: $.props.membersOpen ?? true } }).run(C.Restore.make())
  },
  update: {
    // ---- session ----------------------------------------------------------------
    Restored: ($, { person }) =>
      person ? $.evolve({ boot: "signed-in" }) : $.evolve({ boot: "signed-out", connection: "connecting" }),
    ChangedAuthField: ($, { field, value }) =>
      $.evolve({ auth: (a) => ({ ...a, [field]: value, errors: without(a.errors, field), error: null }) }),
    BlurredAuthField: ($, { field }) => {
      const a = $.model.auth
      if (a[field] === "") return $.model
      return $.evolve({ auth: { ...a, errors: { ...without(a.errors, field), ...pick(authErrors(a), [field]) } } })
    },
    OpenedAuth: ($, { stage }) => $.evolve({ auth: (a) => ({ ...a, stage, step: 1, errors: {}, error: null }) }),
    ClickedAuthBack: ($) =>
      $.evolve({
        auth: (a) =>
          a.stage === "sign-up" && a.step === 2
            ? { ...a, step: 1, error: null }
            : { ...a, stage: "welcome", step: 1, errors: {}, error: null },
      }),
    ToggledShowPassword: ($) => $.evolve({ auth: (a) => ({ ...a, showPassword: !a.showPassword }) }),
    MovedStory: ($, { by, tap }) =>
      $.evolve({
        auth: (a) =>
          tap && (a.heldMs ?? 0) >= STORY_HOLD_MS
            ? { ...a, heldMs: null }
            : { ...a, slide: Math.min(STORY_SLIDES - 1, Math.max(0, a.slide + by)), elapsed: 0, heldMs: null },
      }),
    SkippedStory: ($) => $.evolve({ auth: (a) => ({ ...a, slide: STORY_SLIDES - 1, elapsed: STORY_MS }) }),
    TickedStory: ($, { delta }) =>
      $.evolve({
        auth: (a) => {
          // Held down: count the hold, not the slide.
          if (a.paused && a.heldMs !== null) return { ...a, heldMs: a.heldMs + delta }
          const elapsed = a.elapsed + delta
          if (elapsed < STORY_MS) return { ...a, elapsed }
          return a.slide < STORY_SLIDES - 1 ? { ...a, slide: a.slide + 1, elapsed: 0 } : { ...a, elapsed: STORY_MS }
        },
      }),
    HeldStory: ($, { held, left }) =>
      $.evolve({ auth: (a) => ({ ...a, paused: held, heldMs: held ? 0 : left ? null : a.heldMs }) }),
    ToggledStoryPause: ($) => $.evolve({ auth: (a) => ({ ...a, paused: !a.paused, heldMs: null }) }),
    ChangedReducedMotion: ($, { still }) => $.evolve({ auth: (a) => ({ ...a, still }) }),
    SubmittedAuth: ($) => {
      const a = $.model.auth
      if (a.busy) return $.model
      if (a.stage === "sign-in") {
        const errors = signInErrors(a)
        if (Object.keys(errors).length > 0) return showAuthErrors($, a, errors)
        return $.evolve({ auth: { ...a, busy: true, errors: {}, error: null } }).run(
          C.SignIn.make({ email: a.email, password: a.password }),
        )
      }
      const all = signUpErrors(a)
      if (a.step === 1) {
        const errors = pick(all, STEP_1)
        if (Object.keys(errors).length > 0) return showAuthErrors($, a, errors)
        return $.evolve({ auth: { ...a, step: 2, errors: {}, error: null } })
      }
      if (Object.keys(all).length > 0) return showAuthErrors($, a, all)
      return $.evolve({ auth: { ...a, busy: true, errors: {}, error: null } }).run(
        C.SignUp.make({ email: a.email, password: a.password, handle: a.handle, displayName: a.displayName }),
      )
    },
    SignedIn: ($, { person }) =>
      $.evolve({
        boot: "signed-in",
        auth: (a) => ({
          ...a,
          // A new account gets a moment of celebration first, unless the system asks for less motion.
          celebrate: a.stage === "sign-up" && !a.still ? person.displayName : null,
          stage: "sign-in",
          step: 1,
          busy: false,
          password: "",
          showPassword: false,
          errors: {},
          error: null,
        }),
      }),
    EndedCelebration: ($) => $.evolve({ auth: (a) => ({ ...a, celebrate: null }) }),
    FailedAuth: ($, { reason, field }) =>
      field
        ? showAuthErrors($, { ...$.model.auth, busy: false }, { [field]: reason })
        : $.evolve({ auth: (a) => ({ ...a, busy: false, error: reason }) }),
    ClickedSignOut: ($) => $.run(C.SignOut.make()),
    SignedOut: ($) => $.set(signedOut($.model)),
    EndedSession: ($) => {
      const toast = withToast(signedOut($.model), t("fail.session"))
      return $.set(toast.model).run(...toast.cmds)
    },

    // ---- shell ------------------------------------------------------------------
    ChangedRoute: ($, { route }) => {
      const open = openConversationId({ ...$.model, route })
      // The old Settings › Status page opens Set a status instead.
      const statusPage = settingsRoute(route)?.page === "status"
      const model: ModelT = {
        ...$.model,
        route,
        ui: {
          ...$.model.ui,
          threadRootId: $.model.ui.openThreadAfterNav,
          openThreadAfterNav: null,
          // "N more" in the sidebar opens the Threads list of a room it navigates to.
          threadsPanel: $.model.ui.threadsPanel?.conversationId === open ? $.model.ui.threadsPanel : null,
          // New thread is for the room it was picked in; leaving it cancels.
          startingThread: $.model.ui.startingThread === open ? $.model.ui.startingThread : null,
          threadMenu: false,
          botDrawer: false,
          openLastThread: true,
          menuFor: null,
          selecting: null,
          editing: null,
          sheet: statusPage ? Sheet.Status() : null,
          status: statusPage ? statusDraft($.model) : $.model.ui.status,
          accountMenu: false,
          newOpen: false,
          missing: null,
          readBy: null,
          membersPeek: false,
          memberCard: null,
          // A hover delay still running would bring the card back on the new page.
          senderHover: $.model.ui.senderHover + 1,
          search: null,
          // The divider stays while I'm in the conversation (a Conversation → Room redirect included).
          unread: $.model.ui.unread?.conversationId === open ? $.model.ui.unread : null,
          // Passwords never outlive the page they were typed on.
          password: emptyPassword,
          profileName: null,
          profileError: null,
          profileHandle: null,
          handleError: null,
          photoMenu: false,
          themePaste: null,
          themeError: null,
        },
      }
      const read = readOpen(model)
      const after = $.model.ui.openThreadAfterNav
      return $.set(after ? { ...read.model, store: markThreadReadLocal(read.model.store, after) } : read.model).run(
        ...routeLoads(model),
        ...read.cmds,
        ...(after ? [C.OpenThread.make({ rootId: after }), go(C.MarkThreadRead.make({ rootId: after }))] : []),
      )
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
      return $.set(q.model).run(...p.cmds, ...q.cmds, C.MarkAllDelivered.make(), C.LoadRequests.make())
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
      const openThread = model.ui.threadRootId
      if (
        openThread &&
        event._tag === "MessageUpserted" &&
        event.message.threadRootId === openThread &&
        model.store.threadUnread[openThread]
      ) {
        model = { ...model, store: markThreadReadLocal(model.store, openThread) }
        cmds.push(go(C.MarkThreadRead.make({ rootId: openThread })))
      }
      if (event._tag === "ThreadDeleted" && event.rootMessageId === openThread)
        model = { ...model, ui: { ...model.ui, threadRootId: null, threadMenu: false, threadRename: null } }
      if (event._tag === "GroupChanged") {
        cmds.push(...followRooms(open, model))
        // Roles and overwrites move my permissions silently: ask for the Group (and its roles, if loaded) again.
        if ($.model.store.groups[event.group.id]) cmds.push(C.OpenGroup.make({ groupId: event.group.id }))
        if (model.store.roles[event.group.id]) cmds.push(C.LoadRoles.make({ groupId: event.group.id }))
      }
      // Bootstrap doesn't carry requests: a new one for my Bot loads them.
      if (event._tag === "InboxCreated" && event.item.kind === "bot-request") cmds.push(C.LoadRequests.make())
      // A guest Bot's first reply: reload the conversation so its name and photo arrive (the store knows it after).
      const guestIn = unknownBotAuthor($.model.store, event)
      if (guestIn) cmds.push(C.OpenConversation.make({ conversationId: guestIn }))
      // I left or was removed: close the Group's screens and sheets (the store already forgot it).
      const goneGroup =
        event._tag === "HomeRowRemoved"
          ? event.groupId
          : event._tag === "MemberChanged" && event.removed && sameId(event.member.memberId, model.store.me?.person.id)
            ? event.member.groupId
            : null
      if (goneGroup) {
        const sheet = model.ui.sheet
        if (sheet && "groupId" in sheet && sheet.groupId === goneGroup)
          model = { ...model, ui: { ...model.ui, sheet: null } }
        const r = model.route
        if ((r._tag === "Group" || r._tag === "Room") && r.params.groupId === goneGroup) {
          model = { ...model, ui: { ...model.ui, threadRootId: null, threadMenu: false, threadRename: null } }
          cmds.push(go(Nav.Home.push()))
        }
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
        const where = typingWhere(event)
        const token = model.store.typing[where]?.[event.memberId] ?? 0
        cmds.push(C.ExpireTyping.make({ conversationId: where, memberId: event.memberId, token }))
      }
      const p = withPhotos(model)
      return $.set(p.model).run(...cmds, ...p.cmds)
    },
    ChangedListFilter: ($, { value }) => $.evolve({ ui: (u) => ({ ...u, listFilter: value }) }),
    OpenedRowMenu: ($, { id }) => $.evolve({ ui: (u) => ({ ...u, rowMenu: id }) }),
    ClosedRowMenu: ($) => $.evolve({ ui: (u) => ({ ...u, rowMenu: null }) }),
    SwipedBack: ($) => {
      // One screen up the phone's stack: the thread, then the room to its Group's rooms, then the chat list.
      if ($.model.ui.threadRootId)
        return $.evolve({
          ui: (u) => ({ ...u, threadRootId: null, threadRename: null, threadMenu: false, emoji: null }),
        })
      const r = $.model.route
      switch (r._tag) {
        case "Room":
          return roomsShown($.model)
            ? $.run(go(Nav.Group.push({ params: { groupId: r.params.groupId } })))
            : $.run(go(Nav.Home.push()))
        case "Group":
        case "Conversation":
          return $.run(go(Nav.Home.push()))
        case "SettingsPage":
          return $.run(go(Nav.Settings.push()))
        case "Settings":
        case "Me":
          return $.run(go(Nav.Home.push()))
        default:
          return $.model
      }
    },
    ClickedMarkRead: ($, { conversationId }) => {
      const s = $.model.store
      const row = s.home.find((r) => r.type === "conversation" && r.conversation.id === conversationId)
      const known = Math.max(
        s.conversations[conversationId]?.lastReadSeq ?? 0,
        s.messages[conversationId]?.at(-1)?.seq ?? 0,
        row?.type === "conversation" ? (row.lastMessage?.seq ?? 0) : 0,
      )
      // The server stops at the conversation's last message, so the largest seq reads them all.
      return $.set({ ...$.model, store: markConversationRead(s, conversationId, known) }).run(
        C.MarkRead.make({ conversationId, seq: 2_147_483_647 }),
      )
    },
    ToggledListKindMenu: ($) => $.evolve({ ui: (u) => ({ ...u, listKindMenu: !u.listKindMenu }) }),
    PickedListKind: ($, { kind }) => $.evolve({ ui: (u) => ({ ...u, listKind: kind, listKindMenu: false }) }),
    ToggledListPinned: ($) => {
      const pinned = !$.model.ui.listPinned
      return $.evolve({ ui: (u) => ({ ...u, listPinned: pinned }) }).run(C.SaveListPinned.make({ pinned }))
    },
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
      if ($.model.auth.celebrate !== null) return $.evolve({ auth: (a) => ({ ...a, celebrate: null }) })
      const u = $.model.ui
      if (u.attach) {
        const closed = { ...$.model, ui: { ...u, attach: null } }
        return $.set(closed).run(...freed($.model, closed))
      }
      if (u.accountMenu) return $.evolve({ ui: { ...u, accountMenu: false } })
      if (u.threadMenu) return $.evolve({ ui: { ...u, threadMenu: false } })
      if (u.botDrawer) return $.evolve({ ui: { ...u, botDrawer: false } })
      if (u.threadsPanel) return $.evolve({ ui: { ...u, threadsPanel: null } })
      if (u.memberCard) return $.evolve({ ui: { ...u, memberCard: null } })
      if (u.search) return $.evolve({ ui: { ...u, search: null } })
      if (u.membersPeek) return $.evolve({ ui: { ...u, membersPeek: false } })
      if (u.emoji) return $.evolve({ ui: { ...u, emoji: null } })
      if (u.photoMenu) return $.evolve({ ui: { ...u, photoMenu: false } })
      if (u.listKindMenu) return $.evolve({ ui: { ...u, listKindMenu: false } })
      if (u.fullEditor) return $.evolve({ ui: { ...u, fullEditor: null } })
      if (u.sheet) return $.evolve({ ui: { ...u, sheet: null } })
      if (u.newOpen) return $.evolve({ ui: { ...u, newOpen: false } })
      if (u.menuFor) return $.evolve({ ui: { ...u, menuFor: null } })
      if (activeSelection($.model)) return $.evolve({ ui: { ...u, selecting: null } })
      if (u.startingThread) return $.evolve({ ui: { ...u, startingThread: null } })
      if (u.editing) return $.evolve({ ui: { ...u, editing: null } })
      if (u.threadRename !== null) return $.evolve({ ui: { ...u, threadRename: null } })
      // A reply target is cancelled before its pane closes.
      if (u.threadRootId && u.replyingTo[threadKey(u.threadRootId)])
        return $.set(setReplyTo($.model, threadKey(u.threadRootId), null))
      if (u.threadRootId) return $.evolve({ ui: { ...u, threadRootId: null } })
      const main = openConversationId($.model)
      if (main && u.replyingTo[main]) return $.set(setReplyTo($.model, main, null))
      // Nothing else open: leave the chat.
      const tag = $.model.route._tag
      if (tag === "Conversation" || tag === "Group" || tag === "Room") return $.run(go(Nav.Home.push()))
      return $.model
    },
    Failed: ($, { reason, busy }) => {
      const toast = withToast(busy ? done($.model, busy) : $.model, reason)
      return $.set(toast.model).run(...toast.cmds)
    },
    FailedLoad: ($, { id }) => $.evolve({ ui: (u) => ({ ...u, missing: id }) }),
    ClearedToast: ($, { id }) =>
      $.model.ui.toast?.id === id ? $.evolve({ ui: (u) => ({ ...u, toast: null }) }) : $.model,
    ClickedDismissToast: ($) => $.evolve({ ui: (u) => ({ ...u, toast: null }) }),
    Ignored: ($) => $.model,
    Navigated: ($) => ($.model.ui.emoji ? $.evolve({ ui: (u) => ({ ...u, emoji: null }) }) : $.model),

    // ---- roles, bans, overwrites (SPEC permissions §A) --------------------------------
    LoadedRoles: ($, { groupId, roles }) => $.evolve({ store: (st) => setRoles(st, groupId, roles) }),
    UpsertedRole: ($, { role, open }) => {
      const model = { ...$.model, store: upsertRole($.model.store, role) }
      return $.set(open ? patchGroupSheet(model, { role: role.id, roleName: role.name, roleMenu: false }) : model)
    },
    DeletedRole: ($, { groupId, roleId }) => $.evolve({ store: (st) => removeRole(st, groupId, roleId) }),
    UpdatedMember: ($, { member }) => $.evolve({ store: (st) => setMember(st, member) }),
    LoadedBans: ($, { groupId, bans, more, full }) =>
      $.set(patchGroupSheet({ ...$.model, store: setBans($.model.store, groupId, bans, more) }, { moreBans: full })),
    Banned: ($, { groupId }) => $.run(C.OpenGroup.make({ groupId }), C.LoadMembers.make({ groupId })),
    Unbanned: ($, { groupId, memberId }) => $.evolve({ store: (st) => removeBan(st, groupId, memberId) }),
    Transferred: ($, { groupId }) =>
      $.set(patchGroupSheet($.model, { owner: "" })).run(
        C.OpenGroup.make({ groupId }),
        C.LoadMembers.make({ groupId }),
      ),
    LoadedOverwrites: ($, { kind, id, list }) =>
      $.evolve({ store: (st) => setOverwrites(st, { kind: kind === "section" ? "section" : "room", id }, list) }),
    GotTabInvite: ($, { groupId, code }) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "GroupSettings" && sheet.groupId === groupId
        ? $.set(patchGroupSheet($.model, { invite: code }))
        : $.model
    },
    ClickedRole: ($, { roleId }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings") return $.model
      const role = roleId ? rolesOf($.model.store, sheet.groupId).find((r) => r.id === roleId) : undefined
      return $.set(patchGroupSheet($.model, { role: role?.id ?? null, roleName: role?.name ?? "", roleMenu: false }))
    },
    ClickedNewRole: ($) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "GroupSettings"
        ? $.run(C.CreateRole.make({ groupId: sheet.groupId, name: t("perm.newRole") }))
        : $.model
    },
    ChangedRoleName: ($, { value }) => $.set(patchGroupSheet($.model, { roleName: value.slice(0, 32) })),
    SubmittedRoleName: ($) => {
      const role = openRole($.model)
      const sheet = $.model.ui.sheet
      if (!role || role.everyone || sheet?._tag !== "GroupSettings") return $.model
      const name = (sheet.roleName ?? "").trim()
      if (name === "" || name === role.name) return $.set(patchGroupSheet($.model, { roleName: role.name }))
      const r = changeRole($.model, { name })
      return $.set(r.model).run(...r.cmds)
    },
    ClickedRoleColor: ($, { color }) => {
      const r = changeRole($.model, { color })
      return $.set(r.model).run(...r.cmds)
    },
    ToggledRoleOption: ($, { option, on }) => {
      const r = changeRole($.model, option === "hoist" ? { hoist: on } : { mentionable: on })
      return $.set(r.model).run(...r.cmds)
    },
    ToggledRoleFlag: ($, { flag, on }) => {
      const role = openRole($.model)
      if (!role) return $.model
      const permissions = on ? [...role.permissions, flag] : role.permissions.filter((p) => p !== flag)
      const r = changeRole($.model, { permissions })
      return $.set(r.model).run(...r.cmds)
    },
    ToggledRoleMenu: ($) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "GroupSettings" ? $.set(patchGroupSheet($.model, { roleMenu: !sheet.roleMenu })) : $.model
    },
    ClickedGiveRole: ($, { memberId, roleId, on }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings") return $.model
      return $.set(patchGroupSheet($.model, { roleMenu: false, memberMenu: null })).run(
        C.GiveRole.make({ groupId: sheet.groupId, memberId, roleId, on }),
      )
    },
    PressedRoleHandle: ($, { roleId, y }) => $.set(patchGroupSheet($.model, { drag: { roleId, startY: y, dy: 0 } })),
    DraggedRole: ($, { y }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings" || !sheet.drag) return $.model
      return $.set(patchGroupSheet($.model, { drag: { ...sheet.drag, dy: y - sheet.drag.startY } }))
    },
    DroppedRole: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings" || !sheet.drag) return $.model
      const cmds = moveRoleBy($.model, sheet.drag.roleId, Math.round(sheet.drag.dy / ROLE_ROW))
      return $.set(patchGroupSheet($.model, { drag: null })).run(...cmds)
    },
    SteppedRole: ($, { roleId, by }) => $.run(...moveRoleBy($.model, roleId, by)),
    ToggledMemberMenu: ($, { memberId }) => $.set(patchGroupSheet($.model, { memberMenu: memberId })),
    ClickedRemoveFromGroup: ($, { memberId, name }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings") return $.model
      return $.evolve({
        ui: (u) => ({ ...u, sheet: Sheet.RemoveMember({ groupId: sheet.groupId, memberId, name }) }),
      })
    },
    ClickedConfirm: ($, { kind, id, name }) =>
      $.set(patchGroupSheet($.model, { confirm: { kind, id, name }, memberMenu: null })),
    CancelledConfirm: ($) => $.set(patchGroupSheet($.model, { confirm: null })),
    ConfirmedConfirm: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings" || !sheet.confirm) return $.model
      const { kind, id } = sheet.confirm
      const groupId = sheet.groupId
      const model = patchGroupSheet($.model, { confirm: null, ...(kind === "deleteRole" ? { role: null } : {}) })
      return $.set(model).run(
        kind === "ban"
          ? C.Ban.make({ groupId, memberId: id })
          : kind === "deleteRole"
            ? C.DeleteRole.make({ groupId, roleId: id })
            : C.TransferOwnership.make({ groupId, personId: id }),
      )
    },
    ClickedUnban: ($, { memberId }) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "GroupSettings" ? $.run(C.Unban.make({ groupId: sheet.groupId, memberId })) : $.model
    },
    ClickedMoreBans: ($) => {
      const sheet = $.model.ui.sheet
      const last = sheet?._tag === "GroupSettings" ? $.model.store.bans[sheet.groupId]?.at(-1) : undefined
      return sheet?._tag === "GroupSettings" && last
        ? $.run(C.LoadBans.make({ groupId: sheet.groupId, before: last.createdAt }))
        : $.model
    },
    PickedOwner: ($, { personId }) => $.set(patchGroupSheet($.model, { owner: personId })),
    SelectedScopeTab: ($, { perms }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "RoomSettings" && sheet?._tag !== "SectionSettings") return $.model
      const scope =
        sheet._tag === "RoomSettings"
          ? { kind: "room" as const, id: sheet.roomId }
          : sheet.sectionId
            ? { kind: "section" as const, id: sheet.sectionId }
            : null
      const next = $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, perms } }) })
      return perms && scope
        ? next.run(C.LoadOverwrites.make({ scope }), C.LoadRoles.make({ groupId: sheet.groupId }))
        : next
    },
    PickedTarget: ($, { target }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "RoomSettings" && sheet?._tag !== "SectionSettings") return $.model
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, target } as ScopeSheet }) })
    },
    ToggledTargetMenu: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "RoomSettings" && sheet?._tag !== "SectionSettings") return $.model
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, targetMenu: !sheet.targetMenu } as ScopeSheet }) })
    },
    AddedTarget: ($, { target }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "RoomSettings" && sheet?._tag !== "SectionSettings") return $.model
      return $.evolve({
        ui: (u) => ({
          ...u,
          sheet: {
            ...sheet,
            target,
            targetMenu: false,
            extraTargets: [...(sheet.extraTargets ?? []), target],
          } as ScopeSheet,
        }),
      })
    },
    ClickedOverwrite: ($, { target, flag, state }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "RoomSettings" && sheet?._tag !== "SectionSettings") return $.model
      const scope =
        sheet._tag === "RoomSettings"
          ? { kind: "room" as const, id: sheet.roomId }
          : sheet.sectionId
            ? { kind: "section" as const, id: sheet.sectionId }
            : null
      if (!scope) return $.model
      const tgt = parseTarget(target)
      const rows = overwritesOf($.model.store, scope)
      const row = rows.find((o) => o.target.kind === tgt.kind && o.target.id === tgt.id)
      const next = withOverwriteState(row, flag as Permission, state)
      // Shown at once; the answer replaces the list.
      const list = [
        ...rows.filter((o) => o !== row),
        ...(next.allow.length || next.deny.length ? [{ scope, target: tgt, ...next }] : []),
      ]
      return $.evolve({ store: (st) => setOverwrites(st, scope, list as never) }).run(
        C.SetOverwrite.make({ scope, target: tgt, allow: next.allow, deny: next.deny }),
      )
    },
    ToggledPrivateRoom: ($, { on }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "AddRoom") return $.model
      const next = $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, private: on } }) })
      return on && !$.model.store.roles[sheet.groupId] ? next.run(C.LoadRoles.make({ groupId: sheet.groupId })) : next
    },
    ToggledPrivateMenu: ($) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "AddRoom"
        ? $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, privateMenu: !sheet.privateMenu } }) })
        : $.model
    },
    PickedPrivate: ($, { target, on }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "AddRoom") return $.model
      const x = parseTarget(target)
      const field = x.kind === "role" ? "roleIds" : "memberIds"
      const list = (sheet[field] ?? []).filter((id) => id !== x.id)
      return $.evolve({
        ui: (u) => ({ ...u, sheet: { ...sheet, privateMenu: false, [field]: on ? [...list, x.id] : list } }),
      })
    },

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
        // The rooms sidebar lists each Room's newest open threads (a one-room Group has no sidebar).
        if (view.rooms.length > 1)
          for (const r of view.rooms)
            cmds.push(
              C.LoadThreads.make({
                conversationId: r.room.conversationId,
                closed: false,
                subscribed: true,
                limit: SIDEBAR_LOAD,
              }),
            )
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
    ToggledSection: ($, { sectionId }) =>
      $.evolve({
        ui: (u) => ({
          ...u,
          collapsedSections: u.collapsedSections.includes(sectionId)
            ? u.collapsedSections.filter((s) => s !== sectionId)
            : [...u.collapsedSections, sectionId],
        }),
      }),
    ClickedAddMembers: ($, { groupId }) =>
      $.evolve({ ui: (u) => ({ ...u, sheet: Sheet.AddMembers({ groupId, invite: null }) }) }).run(
        ...(can(myGroupPermissions($.model.store, groupId), "CreateInvites") ? [C.CreateInvite.make({ groupId })] : []),
        C.LoadMePage.make(),
      ),
    CreatedInvite: ($, { invite }) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "AddMembers"
        ? $.evolve({ ui: (u) => ({ ...u, copied: false, sheet: { ...sheet, invite } }) })
        : $.model
    },
    ClickedAddRoom: ($, { groupId }) =>
      $.evolve({ ui: (u) => ({ ...u, sheet: Sheet.AddRoom({ groupId, name: "", sectionId: "", icon: "" }) }) }),
    ChangedRoomField: ($, { field, value }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "AddRoom") return $.model
      const v = field === "name" ? roomNameInput(value) : value
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, [field]: v } }) })
    },
    SubmittedRoom: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "AddRoom" || !isRoomName(sheet.name)) return $.model
      const fields = {
        groupId: sheet.groupId,
        name: sheet.name.trim(),
        sectionId: sheet.sectionId || null,
        icon: sheet.icon || null,
      }
      const r = once(
        $.model,
        Busy.createRoom,
        sheet.private
          ? C.CreatePrivateRoom.make({ ...fields, roleIds: sheet.roleIds ?? [], memberIds: sheet.memberIds ?? [] })
          : C.CreateRoom.make(fields),
      )
      return $.set(r.model).run(...r.cmds)
    },
    CreatedRoom: ($, { room }) =>
      $.set(done($.model, Busy.createRoom))
        .evolve({ ui: (u) => ({ ...u, sheet: null }) })
        .run(go(Nav.Room.push({ params: { groupId: room.groupId, roomId: room.id } }))),
    ClickedAddBotTo: ($, { groupId, botId }) => {
      const name = $.model.store.bots.find((b) => b.bot.id === botId)?.bot.displayName ?? t("who.bot")
      return $.run(C.AddBotToGroup.make({ groupId, botId, name }))
    },
    AddedBot: ($, { name }) => {
      const toast = withToast({ ...$.model, ui: { ...$.model.ui, sheet: null } }, t("addBot.joined", { name }))
      return $.set(toast.model).run(...toast.cmds)
    },
    ClickedGroupSettings: ($, { groupId }) => {
      const name = $.model.store.groups[groupId]?.group.name ?? ""
      return $.evolve({
        ui: (u) => ({
          ...u,
          sheet: Sheet.GroupSettings({ groupId, name, members: null, error: null }),
        }),
      }).run(C.LoadMembers.make({ groupId }), C.LoadRoles.make({ groupId }))
    },
    ClickedRoomSettings: ($, { roomId }) => {
      const view = Object.values($.model.store.groups).find((g) => g?.rooms.some((r) => r.room.id === roomId))
      const room = view?.rooms.find((r) => r.room.id === roomId)?.room
      if (!view || !room || !canManageRooms($.model, view.group.id)) return $.model
      return $.evolve({
        ui: (u) => ({
          ...u,
          sheet: Sheet.RoomSettings({
            fromGroup: $.model.ui.sheet?._tag === "GroupSettings",
            groupId: view.group.id,
            roomId,
            name: room.name,
            topic: room.topic ?? "",
            icon: room.icon ?? "",
            sectionId: room.sectionId ?? "",
          }),
        }),
      })
    },
    ChangedRoomSetting: ($, { field, value }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "RoomSettings") return $.model
      const v = field === "name" ? roomNameInput(value) : value
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, [field]: v } }) })
    },
    SubmittedRoomSettings: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "RoomSettings" || !isRoomName(sheet.name)) return $.model
      const room = $.model.store.groups[sheet.groupId]?.rooms.find((r) => r.room.id === sheet.roomId)?.room
      if (!room) return $.model
      const sectionId = sheet.sectionId || null
      const r = once(
        $.model,
        Busy.saveRoom,
        C.SaveRoom.make({
          groupId: sheet.groupId,
          roomId: sheet.roomId,
          name: sheet.name,
          topic: sheet.topic.trim() || null,
          icon: sheet.icon.trim() || null,
          move: sectionId === room.sectionId ? null : { sectionId, position: room.position },
        }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    ClickedSectionSettings: ($, { groupId, sectionId }) => {
      const view = $.model.store.groups[groupId]
      if (!view || !canManageRooms($.model, groupId)) return $.model
      const name = view.sections.find((s) => s.id === sectionId)?.name ?? ""
      return $.evolve({
        ui: (u) => ({
          ...u,
          sheet: Sheet.SectionSettings({
            fromGroup: $.model.ui.sheet?._tag === "GroupSettings",
            groupId,
            sectionId,
            name,
          }),
        }),
      })
    },
    ChangedSectionName: ($, { value }) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "SectionSettings"
        ? $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, name: value.slice(0, 40) } }) })
        : $.model
    },
    SubmittedSection: ($) => {
      const sheet = $.model.ui.sheet
      const name = sheet?._tag === "SectionSettings" ? sheet.name.trim() : ""
      if (sheet?._tag !== "SectionSettings" || name === "") return $.model
      const r = once(
        $.model,
        Busy.saveSection,
        C.SaveSection.make({ groupId: sheet.groupId, sectionId: sheet.sectionId, name }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    ClickedDeleteSection: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "SectionSettings" || sheet.sectionId === null) return $.model
      const r = once(
        $.model,
        Busy.saveSection,
        C.DeleteSection.make({ groupId: sheet.groupId, sectionId: sheet.sectionId }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    PickedDeleteSection: ($, { groupId, sectionId }) => {
      if (!canEditGroup($.model, groupId)) return $.model
      const r = once(
        { ...$.model, ui: { ...$.model.ui, rowMenu: null } },
        Busy.saveSection,
        C.DeleteSection.make({ groupId, sectionId }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    ClickedDeleteRoom: ($, { roomId }) => {
      const view = Object.values($.model.store.groups).find((g) => g?.rooms.some((r) => r.room.id === roomId))
      const room = view?.rooms.find((r) => r.room.id === roomId)?.room
      if (!view || !room || !canManageRooms($.model, view.group.id)) return $.model
      return $.evolve({
        ui: (u) => ({
          ...u,
          rowMenu: null,
          sheet: Sheet.DeleteRoom({ groupId: view.group.id, roomId, name: room.name }),
        }),
      })
    },
    ConfirmedDeleteRoom: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "DeleteRoom") return $.model
      const r = once($.model, Busy.saveRoom, C.DeleteRoom.make({ groupId: sheet.groupId, roomId: sheet.roomId }))
      return $.set(r.model).run(...r.cmds)
    },
    DeletedRoom: ($, { groupId, roomId }) => {
      const view = $.model.store.groups[groupId]
      const model = patchGroup(done($.model, Busy.saveRoom), groupId, {
        rooms: view?.rooms.map((r) => r.room).filter((r) => r.id !== roomId) ?? [],
      })
      const sheet = model.ui.sheet?._tag === "DeleteRoom" ? null : model.ui.sheet
      return $.set({ ...model, ui: { ...model.ui, sheet } }).run(...followRooms(openConversationId($.model), model))
    },
    SavedGroupLayout: ($, { groupId, busy }) => {
      const model = done($.model, busy)
      // Only from the editor that saved: a closed editor, or another sheet since, stays as it is.
      const sheet = model.ui.sheet
      if ((sheet?._tag !== "RoomSettings" && sheet?._tag !== "SectionSettings") || sheet.groupId !== groupId)
        return $.set(model)
      // Opened from elsewhere (the room's title, the sidebar), a save just closes the editor.
      if (!sheet.fromGroup) return $.set({ ...model, ui: { ...model.ui, sheet: null } })
      const name = model.store.groups[groupId]?.group.name ?? ""
      return $.set({
        ...model,
        ui: { ...model.ui, sheet: Sheet.GroupSettings({ groupId, name, members: null, error: null }) },
      }).run(C.LoadMembers.make({ groupId }))
    },
    LoadedMembers: ($, { groupId, members }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings" || sheet.groupId !== groupId) return $.model
      const p = withPhotos({ ...$.model, ui: { ...$.model.ui, sheet: { ...sheet, members } } })
      return $.set(p.model).run(...p.cmds)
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
      return $.evolve({ ui: (u) => ({ ...u, photoMenu: false, sheet: { ...sheet, error: null } }) }).run(
        C.SetGroupPhoto.make({ groupId: sheet.groupId, file }),
      )
    },
    ClickedRemovePhoto: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings" || !canEditGroup($.model, sheet.groupId)) return $.model
      return $.evolve({ ui: (u) => ({ ...u, photoMenu: false, sheet: { ...sheet, error: null } }) }).run(
        C.SetGroupPhoto.make({ groupId: sheet.groupId, file: null }),
      )
    },
    SelectedGroupTab: ($, { tab, focus }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "GroupSettings") return $.model
      const next = $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, tab, role: null, memberMenu: null } }) })
      // Each tab loads what it shows when it opens.
      const loads: Array<Cmd> =
        tab === "roles"
          ? [C.LoadRoles.make({ groupId: sheet.groupId })]
          : tab === "bans"
            ? [C.LoadBans.make({ groupId: sheet.groupId, before: null })]
            : tab === "invites" && !sheet.invite
              ? [C.CreateTabInvite.make({ groupId: sheet.groupId })]
              : []
      return focus
        ? next.run(
            HtmlCommand.focus(GroupTabRef.at(tab), () => Component.noop),
            ...loads,
          )
        : next.run(...loads)
    },
    ClickedViewGroupPhoto: ($, { groupId }) => {
      const group = $.model.store.groups[groupId]?.group
      const key = group ? photoKey(group) : null
      if (!group || !key) return $.evolve({ ui: (u) => ({ ...u, photoMenu: false }) })
      return $.evolve({ ui: (u) => ({ ...u, photoMenu: false, sheet: Sheet.PhotoView({ key, name: group.name }) }) })
    },
    ChangedMemberSearch: ($, { value }) => {
      const sheet = $.model.ui.sheet
      return sheet?._tag === "GroupSettings"
        ? $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, query: value } }) })
        : $.model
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
          ui: {
            ...model.ui,
            sheet: {
              ...sheet,
              name: renamed ? group.name : sheet.name,
              error: null,
              ...(renamed && { renaming: false }),
            },
          },
        }
      const p = withPhotos(model)
      return $.set(p.model).run(...p.cmds)
    },
    FailedGroupSettings: ($, { reason }) => {
      const model = done($.model, Busy.saveGroup, Busy.saveRooms)
      const sheet = model.ui.sheet
      return $.set(
        sheet?._tag === "GroupSettings" ? { ...model, ui: { ...model.ui, sheet: { ...sheet, error: reason } } } : model,
      )
    },
    ClickedRenameGroup: ($) => {
      const model = editGroupSheet($.model, (s) => ({
        ...s,
        name: $.model.store.groups[s.groupId]?.group.name ?? s.name,
        renaming: true,
        error: null,
      }))
      return model === $.model
        ? $.model
        : $.set({ ...model, ui: { ...model.ui, photoMenu: false } }).run(
            HtmlCommand.select(GroupNameRef, () => Component.noop),
          )
    },
    CancelledGroupRename: ($) =>
      $.set(
        editGroupSheet($.model, (s) => ({
          ...s,
          name: $.model.store.groups[s.groupId]?.group.name ?? s.name,
          renaming: false,
          error: null,
        })),
      ),
    ClickedAddSection: ($) => {
      const model = editGroupSheet($.model, (s) => ({ ...s, newSection: "", roomMenu: null, roomEdit: null }))
      return model === $.model ? $.model : $.set(model).run(HtmlCommand.focus(SectionNameRef, () => Component.noop))
    },
    ChangedNewSection: ($, { value }) =>
      $.set(editGroupSheet($.model, (s) => (s.newSection == null ? s : { ...s, newSection: value.slice(0, 40) }))),
    SubmittedNewSection: ($) => {
      const sheet = $.model.ui.sheet
      const name = sheet?._tag === "GroupSettings" ? (sheet.newSection ?? "").trim() : ""
      if (sheet?._tag !== "GroupSettings" || !canEditGroup($.model, sheet.groupId) || name === "") return $.model
      const r = once(
        editGroupSheet($.model, (s) => ({ ...s, error: null })),
        Busy.saveRooms,
        C.CreateSection.make({ groupId: sheet.groupId, name }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    CancelledSection: ($) => $.set(editGroupSheet($.model, (s) => ({ ...s, newSection: null }))),
    SavedSection: ($, { section }) => {
      const view = $.model.store.groups[section.groupId]
      const model = patchGroup(done($.model, Busy.saveRooms), section.groupId, {
        sections: [...(view?.sections ?? []).filter((x) => x.id !== section.id), section],
      })
      return $.set(editGroupSheet(model, (s) => ({ ...s, newSection: null })))
    },
    ToggledRoomMenu: ($, { roomId }) =>
      $.set(editGroupSheet($.model, (s) => ({ ...s, roomMenu: roomId, ...(roomId && { roomEdit: null }) }))),
    ClickedEditRoom: ($, { roomId }) => {
      const model = editGroupSheet($.model, (s) => {
        const room = $.model.store.groups[s.groupId]?.rooms.find((r) => r.room.id === roomId)?.room
        return room
          ? { ...s, roomMenu: null, newSection: null, roomEdit: { roomId, name: room.name, topic: room.topic ?? "" } }
          : s
      })
      return model === $.model ? $.model : $.set(model).run(HtmlCommand.select(RoomNameRef, () => Component.noop))
    },
    ChangedRoomEdit: ($, { field, value }) =>
      $.set(
        editGroupSheet($.model, (s) =>
          s.roomEdit
            ? {
                ...s,
                roomEdit: { ...s.roomEdit, [field]: field === "name" ? roomNameInput(value) : value.slice(0, 250) },
              }
            : s,
        ),
      ),
    SubmittedRoomEdit: ($) => {
      const sheet = $.model.ui.sheet
      const edit = sheet?._tag === "GroupSettings" ? sheet.roomEdit : null
      if (!edit || !isRoomName(edit.name)) return $.model
      const r = once(
        editGroupSheet($.model, (s) => ({ ...s, error: null })),
        Busy.saveRooms,
        C.UpdateRoom.make({ roomId: edit.roomId, name: edit.name.trim(), topic: edit.topic.trim() || null }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    CancelledRoomEdit: ($) => $.set(editGroupSheet($.model, (s) => ({ ...s, roomEdit: null }))),
    ClickedMoveRoom: ($, { roomId, sectionId, position }) => {
      const model = editGroupSheet($.model, (s) => ({ ...s, roomMenu: null, error: null }))
      if (model === $.model) return $.model
      const r = once(model, Busy.saveRooms, C.MoveRoom.make({ roomId, sectionId, position }))
      return $.set(r.model).run(...r.cmds)
    },
    SavedRoom: ($, { room }) => {
      const view = $.model.store.groups[room.groupId]
      const model = patchGroup(done($.model, Busy.saveRooms), room.groupId, {
        rooms: (view?.rooms ?? []).map((r) => (r.room.id === room.id ? room : r.room)),
      })
      return $.set(editGroupSheet(model, (s) => (s.roomEdit?.roomId === room.id ? { ...s, roomEdit: null } : s)))
    },
    LoadedPhoto: ($, { key, url }) => $.evolve({ ui: (u) => ({ ...u, photos: { ...u.photos, [key]: url } }) }),
    ClickedLeave: ($, { groupId }) => $.evolve({ ui: (u) => ({ ...u, sheet: null }) }).run(C.Leave.make({ groupId })),
    LeftGroup: ($) => $.run(go(Nav.Home.push())),
    ClickedOpenPage: ($, { messageId, title }) =>
      $.evolve({ ui: (u) => ({ ...u, sheet: Sheet.HtmlPage({ messageId, title }) }) }),
    ClosedSheet: ($) =>
      $.evolve({
        ui: (u) => ({
          ...u,
          sheet: null,
          photoError: null,
          password: emptyPassword,
          photoMenu: false,
          selectOpen: null,
        }),
      }),
    OpenedSelect: ($, { key }) => $.evolve({ ui: (u) => ({ ...u, selectOpen: key }) }),
    ClosedSelect: ($) => $.evolve({ ui: (u) => ({ ...u, selectOpen: null }) }),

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
    LoadedThread: ($, { root, replies, subscribed }) => {
      // Live replies that arrived while the thread loaded aren't in the answer; keep them.
      const live = ($.model.store.threads[root.id] ?? []).filter((m) => !replies.some((r) => r.id === m.id))
      const unknown = unknownApprovals($.model.store, replies)
      return $.evolve({
        store: (s) =>
          setThreadSubscribed(
            {
              ...s,
              threads: { ...s.threads, [root.id]: live.reduce(upsertMessage, replies) },
              messages: s.messages[root.conversationId]
                ? { ...s.messages, [root.conversationId]: upsertMessage(s.messages[root.conversationId]!, root) }
                : s.messages,
            },
            root.id,
            subscribed,
          ),
      }).run(...(unknown.length ? [C.LoadApprovals.make({ ids: unknown })] : []))
    },
    ChangedDraft: ($, { key, value }) => {
      const model = changeDraft($.model, key, value)
      const target = draftTarget(model, key)
      // A new @query asks which Bots may answer here as guests.
      const q = mentionQuery(value)
      const guests = target && q ? [C.SearchGuests.make({ conversationId: target.conversationId, query: q.query })] : []
      // Typing in a thread shows in that thread, not in the room; each place has its own cool-down.
      const where = target?.threadRootId ?? target?.conversationId
      if (!target || !where || value === "" || model.ui.typingSent.includes(where)) return $.set(model).run(...guests)
      return $.set({ ...model, ui: { ...model.ui, typingSent: [...model.ui.typingSent, where] } }).run(
        C.SendTyping.make({ conversationId: target.conversationId, threadRootId: target.threadRootId }),
        ...guests,
      )
    },
    LoadedGuests: ($, { conversationId, query, bots }) =>
      $.evolve({ ui: (u) => ({ ...u, mentionGuests: { conversationId, query, bots } }) }),
    CooledTyping: ($, { where }) =>
      $.evolve({ ui: (u) => ({ ...u, typingSent: u.typingSent.filter((c) => c !== where) }) }),
    PressedComposerKey: ($, { key, draftKey }) => {
      const target = draftTarget($.model, draftKey)
      const draft = $.model.ui.drafts[draftKey] ?? ""
      // Telegram desktop: Up in an empty composer edits my last message here.
      if (key === "ArrowUp" && draft === "" && target) {
        const last = lastEditable($.model.store, target.conversationId, target.threadRootId)
        return last
          ? $.evolve({ ui: (u) => ({ ...u, menuFor: null, editing: { messageId: last.id, body: last.body } }) }).run(
              C.FocusEdit.make({ messageId: last.id }),
            )
          : $.model
      }
      const q = mentionQuery(draft)
      if (!target || !q) return $.model
      const list = [
        ...groupMentionRows($.model, target.conversationId, q.query).map((g) => ({ handle: g.name })),
        ...mentionCandidates(
          mentionMembers($.model, target.conversationId),
          q.query,
          $.model.store.me?.person.id ?? null,
          mentionGuests($.model, target.conversationId, q.query),
          contactIds($.model.store),
        ),
      ]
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
    ToggledEmoji: ($, { key }) =>
      $.evolve({
        ui: (u) => ({
          ...u,
          emoji:
            u.emoji?.key === key
              ? null
              : { key, query: "", tab: u.recentEmoji.length > 0 ? "recent" : EMOJI_CATEGORIES[0]!.id },
        }),
      }),
    ChangedEmojiQuery: ($, { value }) =>
      $.evolve({ ui: (u) => ({ ...u, emoji: u.emoji && { ...u.emoji, query: value } }) }),
    PickedEmojiTab: ($, { tab }) =>
      $.evolve({ ui: (u) => ({ ...u, emoji: u.emoji && { ...u.emoji, query: "", tab } }) }),
    ClosedEmoji: ($) => $.evolve({ ui: (u) => ({ ...u, emoji: null }) }),
    PickedEmoji: ($, { key, char }) => {
      const at = $.model.ui.selection
      const r = insertAt($.model.ui.drafts[key] ?? "", at?.key === key ? at : null, char)
      const model = changeDraft($.model, key, r.text)
      const recentEmoji = pushRecent(model.ui.recentEmoji, char)
      return $.set({
        ...model,
        ui: { ...model.ui, recentEmoji, selection: { key, x: at?.x ?? 0, y: at?.y ?? 0, ...r.sel } },
      }).run(C.SaveRecentEmoji.make({ recent: recentEmoji }))
    },
    SubmittedDraft: ($, { draftKey }) => {
      const target = draftTarget($.model, draftKey)
      if (!target) return $.model
      const r = submitDraft($.model, draftKey, target)
      return r.send
        ? $.set({ ...r.model, ui: { ...r.model.ui, selection: null, fullEditor: null } }).run(C.Send.make(r.send))
        : $.model
    },
    ToggledAlsoSend: ($) => $.evolve({ ui: (u) => ({ ...u, alsoSendToRoom: !u.alsoSendToRoom }) }),
    ClickedReply: ($, { draftKey, messageId }) => {
      const model = setReplyTo($.model, draftKey, messageId)
      return $.set({ ...model, ui: { ...model.ui, menuFor: null } }).run(
        C.FocusComposer.make({ pane: draftKey.startsWith("t:") ? "thread" : "main" }),
      )
    },
    ClickedCancelReply: ($, { draftKey }) => $.set(setReplyTo($.model, draftKey, null)),
    ClickedQuote: ($, { messageId, pane }) => $.run(C.ShowMessage.make({ messageId, pane })),
    Sent: ($, { clientId, message }) => {
      const model = sendSucceeded($.model, clientId, message)
      const free = freed($.model, model)
      const kind = model.store.conversations[message.conversationId]?.conversation.kind
      // New thread was picked here: this message starts it.
      const starts = message.threadRootId === null && model.ui.startingThread === message.conversationId
      // A Bot answers in a thread under my message: open it so the reply streams in view.
      const opens =
        message.threadRootId === null &&
        message.conversationId === openConversationId(model) &&
        (starts ||
          (kind === "bot-chat" && chatModeOf(model, message.conversationId) !== "single") ||
          mentionsBot(model.store, message))
      // Sent after I left the room: it isn't opened, but it was the one that started the thread.
      if (!opens) return $.set(starts ? { ...model, ui: { ...model.ui, startingThread: null } } : model).run(...free)
      return $.set({
        ...model,
        store: { ...model.store, threads: { [message.id]: [], ...model.store.threads } },
        ui: {
          ...model.ui,
          threadRootId: message.id,
          menuFor: null,
          alsoSendToRoom: false,
          startingThread: starts ? null : model.ui.startingThread,
        },
      }).run(C.OpenThread.make({ rootId: message.id }), ...free)
    },
    FailedSend: ($, { clientId, reason }) => {
      const toast = withToast(sendFailed($.model, clientId), reason)
      return $.set(toast.model).run(...toast.cmds)
    },
    ClickedRetry: ($, { clientId }) => {
      const r = retrySend($.model, clientId)
      if (!r.send) return $.model
      return $.set(r.model).run(
        r.content
          ? CC.SendContent.make({ ...r.send, content: r.content.content ?? null, uploads: r.content.uploads })
          : C.Send.make(r.send),
      )
    },
    // ---- attach menu, voice and content -------------------------------------------
    ToggledAttach: ($, { draftKey }) => {
      const u = $.model.ui
      const next = {
        ...$.model,
        ui: {
          ...u,
          emoji: null,
          // Opens on the first tab the room allows (Gallery, unless media is off here).
          attach: u.attach?.draftKey === draftKey ? null : emptyAttach(draftKey, firstAttachTab($.model, draftKey)),
        },
      }
      return $.set(next).run(...freed($.model, next))
    },
    ClosedAttach: ($) => {
      const closed = { ...$.model, ui: { ...$.model.ui, attach: null } }
      return $.set(closed).run(...freed($.model, closed))
    },
    PickedAttachTab: ($, { tab }) => {
      const next = withAttach($.model, (a) => {
        const r = attachReduce(a, { _tag: "Tab", tab })
        return {
          ...a,
          ...r,
          pool: r.tab === a.tab ? a.pool : [],
          caption: r.tab === a.tab ? a.caption : "",
          error: null,
        }
      })
      return $.set(next).run(...freed($.model, next))
    },
    ExpandedAttach: ($, { expanded }) =>
      $.set(withAttach($.model, (a) => ({ ...a, ...attachReduce(a, { _tag: "Expand", expanded }) }))),
    ClickedAttachPick: ($, { source }) =>
      $.run(
        HtmlFiles.pick(
          ({ files }) => Message.PickedFiles({ files }),
          source === "gallery"
            ? { accept: [...ALBUM_IMAGE_TYPES, "video/*"], multiple: true }
            : source === "camera"
              ? { accept: [...ALBUM_IMAGE_TYPES, "video/*"], capture: "environment" }
              : source === "audio"
                ? { accept: ["audio/*"], multiple: true }
                : { multiple: true },
        ),
      ),
    PickedFiles: ($, { files }) => {
      if (files.length === 0) return $.model
      // The dialog's accept is only a hint: Gallery never takes what the server stores as a file.
      const gallery = $.model.ui.attach?.tab === "gallery" ? forGallery(files) : { ok: files, refused: false }
      const { ok, tooBig } = withinLimit(gallery.ok)
      const error = tooBig ? t("attach.tooBig") : gallery.refused ? t("attach.notAlbum") : null
      const model = withAttach($.model, (a) => ({ ...a, error }))
      return ok.length === 0 ? $.set(model) : $.set(model).run(CC.ProbeFiles.make({ files: ok }))
    },
    DroppedFiles: ($, { draftKey, files }) => {
      if (files.length === 0) return $.evolve({ ui: (u) => ({ ...u, dropping: false }) })
      const { ok, tooBig } = withinLimit(files)
      const kinds = ok.map((f) => kindOfType(f.type))
      const tab = kinds.every((k) => k === "image" || k === "video")
        ? "gallery"
        : kinds.every((k) => k === "audio")
          ? "audio"
          : "file"
      const u = $.model.ui
      const next = {
        ...$.model,
        ui: {
          ...u,
          dropping: false,
          emoji: null,
          attach: {
            ...(u.attach?.draftKey === draftKey && u.attach.tab === tab ? u.attach : emptyAttach(draftKey, tab)),
            error: tooBig ? t("attach.tooBig") : null,
          },
        },
      }
      return $.set(next).run(...freed($.model, next), ...(ok.length === 0 ? [] : [CC.ProbeFiles.make({ files: ok })]))
    },
    DraggedFiles: ($, { over }) => $.evolve({ ui: (u) => ({ ...u, dropping: over }) }),
    ProbedFiles: ($, { items }) => $.set(withAttach($.model, (a) => ({ ...pickAttach(a, items), error: a.error }))),
    ToggledPicked: ($, { key }) =>
      $.set(
        withAttach($.model, (a) => {
          const item = a.pool.find((p) => p.key === key)
          return item ? { ...a, ...attachReduce(a, { _tag: "Toggle", item }) } : a
        }),
      ),
    ChangedCaption: ($, { value }) => $.set(withAttach($.model, (a) => ({ ...a, caption: value }))),
    ChangedPollQuestion: ($, { value }) =>
      $.set(withAttach($.model, (a) => ({ ...a, poll: { ...a.poll, question: value } }))),
    ChangedPollOption: ($, { index, value }) =>
      $.set(
        withAttach($.model, (a) => ({
          ...a,
          poll: { ...a.poll, options: a.poll.options.map((o, i) => (i === index ? value : o)) },
        })),
      ),
    AddedPollOption: ($) =>
      $.set(
        withAttach($.model, (a) =>
          a.poll.options.length >= MAX_POLL_OPTIONS
            ? a
            : { ...a, poll: { ...a.poll, options: [...a.poll.options, ""] } },
        ),
      ),
    RemovedPollOption: ($, { index }) =>
      $.set(
        withAttach($.model, (a) =>
          a.poll.options.length <= 2
            ? a
            : { ...a, poll: { ...a.poll, options: a.poll.options.filter((_, i) => i !== index) } },
        ),
      ),
    ToggledPollFlag: ($, { flag }) =>
      $.set(withAttach($.model, (a) => ({ ...a, poll: { ...a.poll, [flag]: !a.poll[flag] } }))),
    ChangedTodoTitle: ($, { value }) =>
      $.set(withAttach($.model, (a) => ({ ...a, todo: { ...a.todo, title: value } }))),
    ChangedTodoItem: ($, { index, value }) =>
      $.set(
        withAttach($.model, (a) => ({
          ...a,
          todo: { ...a.todo, items: a.todo.items.map((o, i) => (i === index ? value : o)) },
        })),
      ),
    AddedTodoItem: ($) =>
      $.set(
        withAttach($.model, (a) =>
          a.todo.items.length >= MAX_TODO_ITEMS ? a : { ...a, todo: { ...a.todo, items: [...a.todo.items, ""] } },
        ),
      ),
    RemovedTodoItem: ($, { index }) =>
      $.set(
        withAttach($.model, (a) =>
          a.todo.items.length <= 1
            ? a
            : { ...a, todo: { ...a.todo, items: a.todo.items.filter((_, i) => i !== index) } },
        ),
      ),
    ToggledTodoOthers: ($) =>
      $.set(withAttach($.model, (a) => ({ ...a, todo: { ...a.todo, othersCanMark: !a.todo.othersCanMark } }))),
    ChangedLocation: ($, { field, value }) =>
      $.set(withAttach($.model, (a) => ({ ...a, location: { ...a.location, [field]: value }, error: null }))),
    ClickedLocate: ($) =>
      $.set(withAttach($.model, (a) => ({ ...a, location: { ...a.location, locating: true }, error: null }))).run(
        CC.Locate.make(),
      ),
    Located: ($, { latitude, longitude }) =>
      $.set(
        withAttach($.model, (a) => ({
          ...a,
          location: {
            ...a.location,
            latitude: latitude.toFixed(6),
            longitude: longitude.toFixed(6),
            link: "",
            locating: false,
          },
        })),
      ),
    FailedLocate: ($, { reason }) =>
      $.set(withAttach($.model, (a) => ({ ...a, location: { ...a.location, locating: false }, error: reason }))),
    ChangedContact: ($, { field, value }) =>
      $.set(withAttach($.model, (a) => ({ ...a, contact: { ...a.contact, [field]: value } }))),
    PickedContactMember: ($, { memberId }) => {
      const a = $.model.ui.attach
      if (!a) return $.model
      const who = whoOf(directory($.model.store), memberId)
      return sendAttach($, a.draftKey, payloadOf(a, { id: memberId, name: who.name }))
    },
    SentAttach: ($) => {
      const a = $.model.ui.attach
      return a ? sendAttach($, a.draftKey, payloadOf(a, null)) : $.model
    },
    UploadProgressed: ($, { clientId, fraction }) =>
      $.evolve({
        ui: (u) => {
          const p = u.pending[clientId]
          return p ? { ...u, pending: { ...u.pending, [clientId]: { ...p, progress: fraction } } } : u
        },
      }),
    UploadedFile: ($, { clientId, key, mediaId }) =>
      $.evolve({
        ui: (u) => {
          const p = u.pending[clientId]
          const uploads = p?.uploads?.map((x) => (x.key === key ? { ...x, mediaId } : x))
          return p && uploads ? { ...u, pending: { ...u.pending, [clientId]: { ...p, uploads } } } : u
        },
      }),
    PressedMic: ($, { draftKey, x }) =>
      $.model.ui.recording
        ? $.model
        : $.evolve({ ui: (u) => ({ ...u, recording: { draftKey, ms: 0, startX: x, cancelling: false } }) }).run(
            CC.RecordVoice.make({ draftKey }),
          ),
    MovedMic: ($, { x }) => {
      const r = $.model.ui.recording
      if (!r) return $.model
      const toStart = dirOf(locale()) === "rtl" ? x - r.startX : r.startX - x
      const cancelling = toStart > MIC_CANCEL_PX
      return cancelling === r.cancelling
        ? $.model
        : $.evolve({ ui: (u) => ({ ...u, recording: { ...r, cancelling } }) })
    },
    ReleasedMic: ($, { cancel }) => {
      const r = $.model.ui.recording
      return r ? $.run(CC.StopRecording.make({ send: !cancel && !r.cancelling })) : $.model
    },
    TickedRecording: ($, { ms }) =>
      $.evolve({ ui: (u) => ({ ...u, recording: u.recording && { ...u.recording, ms } }) }),
    CancelledRecording: ($) => $.evolve({ ui: (u) => ({ ...u, recording: null }) }),
    FailedRecording: ($, { reason }) => {
      const r = withToast({ ...$.model, ui: { ...$.model.ui, recording: null } }, reason)
      return $.set(r.model).run(...r.cmds)
    },
    RecordedVoice: ($, { draftKey, key, name, type, size, durationMs, waveform }) => {
      const model = { ...$.model, ui: { ...$.model.ui, recording: null } }
      return sendAttach(
        $,
        draftKey,
        {
          body: "",
          content: null,
          uploads: [
            { key, type, size, meta: { name, kind: "voice", durationMs, waveform: [...waveform] }, preview: "" },
          ],
        },
        model,
      )
    },
    ClickedPollOption: ($, { messageId, optionId }) => {
      const m = findMessage($.model, messageId)
      if (m?.content?._tag !== "poll" || !canVote(m.content)) return $.model
      if (!m.content.poll.multiple) return $.run(CC.Vote.make({ messageId, optionIds: [optionId] }))
      const picks = $.model.ui.pollPicks[messageId] ?? []
      const next = picks.includes(optionId) ? picks.filter((x) => x !== optionId) : [...picks, optionId]
      return $.evolve({ ui: (u) => ({ ...u, pollPicks: { ...u.pollPicks, [messageId]: next } }) })
    },
    ClickedVote: ($, { messageId }) => {
      const picks = $.model.ui.pollPicks[messageId] ?? []
      if (picks.length === 0) return $.model
      const { [messageId]: _, ...pollPicks } = $.model.ui.pollPicks
      return $.evolve({ ui: (u) => ({ ...u, pollPicks }) }).run(CC.Vote.make({ messageId, optionIds: picks }))
    },
    ClickedRetractVote: ($, { messageId }) => $.run(CC.Vote.make({ messageId, optionIds: [] })),
    ClickedClosePoll: ($, { messageId }) => $.run(CC.ClosePoll.make({ messageId })),
    ClickedTodoItem: ($, { messageId, itemId, done }) => $.run(CC.MarkTodo.make({ messageId, itemId, done })),
    OpenedMedia: ($, { messageId, index }) =>
      $.evolve({ ui: (u) => ({ ...u, menuFor: null, sheet: Sheet.MediaViewer({ messageId, index, zoom: false }) }) }),
    MovedMedia: ($, { delta }) => {
      const s = $.model.ui.sheet
      if (s?._tag !== "MediaViewer") return $.model
      const m = findMessage($.model, s.messageId)
      const n = m?.content?._tag === "media" ? m.content.items.length : 0
      const index = Math.max(0, Math.min(n - 1, s.index + delta))
      return index === s.index ? $.model : $.evolve({ ui: (u) => ({ ...u, sheet: { ...s, index, zoom: false } }) })
    },
    ToggledZoom: ($) => {
      const s = $.model.ui.sheet
      return s?._tag === "MediaViewer" ? $.evolve({ ui: (u) => ({ ...u, sheet: { ...s, zoom: !s.zoom } }) }) : $.model
    },
    Upserted: ($, { message }) =>
      $.evolve({
        store: (s) =>
          applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: openConversationId($.model) }),
      }),
    ClickedOpenThread: ($, { rootId }) =>
      $.evolve({
        store: (s) => markThreadReadLocal(s, rootId),
        ui: (u) => ({
          ...u,
          threadRootId: rootId,
          threadRename: null,
          threadMenu: false,
          menuFor: null,
          alsoSendToRoom: false,
          emoji: null,
        }),
      }).run(C.OpenThread.make({ rootId }), go(C.MarkThreadRead.make({ rootId }))),
    ClickedCloseThread: ($) =>
      $.evolve({
        ui: (u) => ({
          ...u,
          threadRootId: null,
          threadRename: null,
          threadMenu: false,
          emoji: null,
        }),
      }),
    // ---- threads list, sidebar threads, close / reopen / delete ----
    ClickedThreadsButton: ($, { conversationId }) =>
      $.model.ui.threadsPanel?.conversationId === conversationId
        ? $.evolve({ ui: (u) => ({ ...u, threadsPanel: null }) })
        : $.evolve({ ui: (u) => ({ ...u, threadsPanel: { conversationId, closed: false, query: "" } }) }).run(
            C.LoadThreads.make({ conversationId, closed: false, subscribed: false, limit: THREADS_PAGE }),
          ),
    ClickedMoreThreads: ($, { groupId, roomId, conversationId }) => {
      const panel = { conversationId, closed: false, query: "" }
      const load = C.LoadThreads.make({ conversationId, closed: false, subscribed: false, limit: THREADS_PAGE })
      return conversationId === openConversationId($.model)
        ? $.evolve({ ui: (u) => ({ ...u, threadsPanel: panel }) }).run(load)
        : $.evolve({ ui: (u) => ({ ...u, threadsPanel: panel }) }).run(
            load,
            go(Nav.Room.push({ params: { groupId, roomId } })),
          )
    },
    ClosedThreadsPanel: ($) => $.evolve({ ui: (u) => ({ ...u, threadsPanel: null }) }),
    PickedThreadsTab: ($, { closed }) => {
      const p = $.model.ui.threadsPanel
      return p
        ? $.evolve({ ui: (u) => ({ ...u, threadsPanel: { ...p, closed } }) }).run(
            C.LoadThreads.make({ conversationId: p.conversationId, closed, subscribed: false, limit: THREADS_PAGE }),
          )
        : $.model
    },
    ChangedThreadsQuery: ($, { value }) =>
      $.evolve({ ui: (u) => ({ ...u, threadsPanel: u.threadsPanel && { ...u.threadsPanel, query: value } }) }),
    LoadedThreads: ($, { conversationId, page }) => $.evolve({ store: (s) => loadThreadList(s, conversationId, page) }),
    ClickedThreadRow: ($, { groupId, roomId, rootId }) => {
      const room = groupId ? $.model.store.groups[groupId]?.rooms.find((r) => r.room.id === roomId) : undefined
      const here = !room || room.room.conversationId === openConversationId($.model)
      if (here || !groupId || !roomId)
        return $.evolve({
          store: (s) => markThreadReadLocal(s, rootId),
          ui: (u) => ({
            ...u,
            threadRootId: rootId,
            threadsPanel: null,
            threadMenu: false,
            threadRename: null,
            menuFor: null,
            alsoSendToRoom: false,
            emoji: null,
          }),
        }).run(C.OpenThread.make({ rootId }), go(C.MarkThreadRead.make({ rootId })))
      // Another room: its route opens the thread once entered (ChangedRoute).
      return $.evolve({ ui: (u) => ({ ...u, openThreadAfterNav: rootId, threadsPanel: null }) }).run(
        go(Nav.Room.push({ params: { groupId, roomId } })),
      )
    },
    ToggledThreadMenu: ($) => $.evolve({ ui: (u) => ({ ...u, threadMenu: !u.threadMenu }) }),
    ClickedSetThreadClosed: ($, { closed, rootId }) => {
      const id = rootId ?? rootOf($.model)?.id
      return id
        ? $.evolve({ ui: (u) => ({ ...u, threadMenu: false }) }).run(C.SetThreadClosed.make({ rootId: id, closed }))
        : $.model
    },
    ClickedFollowThread: ($, { on, rootId }) => {
      const id = rootId ?? rootOf($.model)?.id
      return id
        ? $.evolve({ ui: (u) => ({ ...u, threadMenu: false }) }).run(C.FollowThread.make({ rootId: id, on }))
        : $.model
    },
    ClickedMarkThreadRead: ($, { rootId }) =>
      $.evolve({ store: (s) => markThreadReadLocal(s, rootId) }).run(go(C.MarkThreadRead.make({ rootId }))),
    FollowedThread: ($, { rootId, on }) => $.evolve({ store: (s) => setThreadSubscribed(s, rootId, on) }),
    ClickedDeleteThread: ($, { rootId }) => {
      const id = rootId ?? rootOf($.model)?.id
      return id
        ? $.evolve({ ui: (u) => ({ ...u, threadMenu: false, sheet: Sheet.DeleteThread({ rootId: id }) }) })
        : $.model
    },
    ConfirmedDeleteThread: ($, { rootId }) =>
      $.evolve({ ui: (u) => ({ ...u, sheet: null }) }).run(C.DeleteThread.make({ rootId })),
    DeletedThread: ($, { rootId }) =>
      $.model.ui.threadRootId === rootId
        ? $.evolve({ ui: (u) => ({ ...u, threadRootId: null, threadMenu: false, threadRename: null }) })
        : $.model,
    // From a Bot chat's drawer (`rootId`): opens that thread first, then renames it in its header.
    ClickedRenameThread: ($, { rootId }) => {
      const id = rootId ?? $.model.ui.threadRootId
      const root =
        rootId === undefined
          ? rootOf($.model)
          : Object.values($.model.store.threadLists)
              .flat()
              .find((m) => m.id === id)
      if (!root || !id) return $.model
      const opens = id !== $.model.ui.threadRootId
      return $.evolve({
        ui: (u) => ({ ...u, threadRootId: id, threadRename: threadName(root), threadMenu: false, botDrawer: false }),
      }).run(...(opens ? [C.OpenThread.make({ rootId: id })] : []), C.FocusThreadName.make())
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
    ClickedStartThread: ($, { conversationId }) =>
      $.evolve({
        ui: (u) => ({ ...u, startingThread: conversationId, threadsPanel: null, threadRootId: null }),
      }).run(C.FocusComposer.make({ pane: "main" })),
    ClickedCancelStartThread: ($) => $.evolve({ ui: (u) => ({ ...u, startingThread: null }) }),
    // A Bot chat's New thread. A phone shows the composer only for it (StartScreen), with the New thread strip.
    ClickedNewThread: ($) =>
      $.evolve({
        ui: (u) => ({
          ...u,
          threadRootId: null,
          botDrawer: false,
          startingThread: $.model.windowWidth < 768 ? openConversationId($.model) : u.startingThread,
        }),
      }).run(C.FocusComposer.make({ pane: "main" })),
    OpenedMessageMenu: ($, { messageId, pane }) => {
      const menuPane = pane ?? "main"
      if ($.model.ui.menuFor === messageId && $.model.ui.menuPane === menuPane) return $.model
      // Who read it shows only in the main flow's menu.
      const r =
        menuPane === "thread"
          ? { model: { ...$.model, ui: { ...$.model.ui, menuFor: messageId, readBy: null } }, cmds: [] }
          : openMenu($.model, messageId)
      return $.set({ ...r.model, ui: { ...r.model.ui, menuPane } }).run(...r.cmds)
    },
    ClosedMessageMenu: ($) => $.evolve({ ui: (u) => ({ ...closeReactPicker(u), menuFor: null, readBy: null }) }),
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
      const toast = withToast({ ...$.model, ui: { ...$.model.ui, editing: { messageId, body } } }, reason)
      return $.set(toast.model).run(...toast.cmds)
    },
    ClickedDelete: ($, { messageId }) =>
      $.evolve({ ui: (u) => ({ ...u, menuFor: null }) }).run(C.Delete.make({ messageId })),
    // ---- select messages (SPEC decision 13) ----
    ClickedSelect: ($, { messageId, pane }) => {
      const where = paneWhere($.model, pane)
      return where && stillSelectable($.model, [messageId]).length > 0
        ? $.evolve({ ui: (u) => ({ ...u, menuFor: null, readBy: null, selecting: { pane, where, ids: [messageId] } }) })
        : $.model
    },
    ToggledSelected: ($, { messageId }) =>
      $.evolve({ ui: (u) => ({ ...u, selecting: toggleSelected($.model, messageId) }) }),
    ClickedCancelSelect: ($) => $.evolve({ ui: (u) => ({ ...u, selecting: null }) }),
    ClickedCopySelected: ($) => {
      const dir = directory($.model.store)
      const text = copyText(selectedMessages($.model), (id) => whoOf(dir, id).name, timeLabel)
      return $.evolve({ ui: (u) => ({ ...u, selecting: null }) }).run(C.CopyText.make({ text }))
    },
    ClickedDeleteSelected: ($) => {
      const list = selectedMessages($.model)
      return canDeleteAll($.model.store, list)
        ? $.evolve({ ui: (u) => ({ ...u, sheet: Sheet.DeleteMessages({ ids: list.map((m) => m.id) }) }) })
        : $.model
    },
    // The selection stays until the call works, so a failure can be retried.
    ConfirmedDeleteMessages: ($, { ids }) =>
      $.evolve({ ui: (u) => ({ ...u, sheet: null }) }).run(C.DeleteMessages.make({ ids })),
    DeletedMessages: ($) => $.evolve({ ui: (u) => ({ ...u, selecting: null }) }),
    ClickedForward: ($, { messageIds }) => {
      const r = openForward($.model, messageIds)
      return $.set(r.model).run(...r.cmds)
    },
    ChangedForwardQuery: ($, { value }) =>
      $.evolve({ ui: (u) => ({ ...u, sheet: u.sheet?._tag === "Forward" ? { ...u.sheet, query: value } : u.sheet }) }),
    ToggledHideSender: ($, { hide }) =>
      $.evolve({
        ui: (u) => ({ ...u, sheet: u.sheet?._tag === "Forward" ? { ...u.sheet, hideSender: hide } : u.sheet }),
      }),
    PickedForwardTarget: ($, { conversationId }) => {
      const s = $.model.ui.sheet
      if (s?._tag !== "Forward") return $.model
      // Deleted or gone since the picker opened: not sent.
      const messageIds = stillSelectable($.model, s.ids).map((m) => m.id)
      if (messageIds.length === 0) return $.evolve({ ui: (u) => ({ ...u, sheet: null }) })
      const clientId = `fwd-${$.model.ui.sessionId}-${$.model.ui.nextClient}`
      // The selection ends when Forward works and opens the target (OpenedConversation).
      return $.evolve({ ui: (u) => ({ ...u, sheet: null, nextClient: u.nextClient + 1 }) }).run(
        C.Forward.make({ messageIds, toConversationId: conversationId, hideSender: s.hideSender, clientId }),
      )
    },
    ClickedReact: ($, { messageId, emoji, on }) => {
      const u = $.model.ui
      const react = C.React.make({ messageId, emoji, on })
      // Picked from the full set in the message's menu: it joins Recent, as in the composer.
      if (u.emoji?.key !== `react:${messageId}`) return $.evolve({ ui: { ...u, menuFor: null } }).run(react)
      const recentEmoji = pushRecent(u.recentEmoji, emoji)
      return $.evolve({ ui: { ...u, emoji: null, menuFor: null, recentEmoji } }).run(
        react,
        C.SaveRecentEmoji.make({ recent: recentEmoji }),
      )
    },
    ExpiredTyping: ($, { conversationId, memberId, token }) =>
      $.evolve({ store: (s) => expireTyping(s, conversationId, memberId, token) }),
    ClickedOpenChat: ($, { personId }) => $.run(C.OpenChat.make({ personId })),
    // ---- room frame: members panel and search in the top bar ----
    // Docked: a per-device choice, and it takes the side back from an open thread. Over the page: just this visit.
    ClickedMembers: ($) => {
      const u = $.model.ui
      if (!membersFit($.model)) return $.evolve({ ui: { ...u, membersPeek: !u.membersPeek, memberCard: null } })
      const open = u.threadRootId !== null || !u.membersOpen
      return $.evolve({
        ui: { ...u, membersOpen: open, threadRootId: null, threadRename: null, memberCard: null },
      }).run(C.SaveMembersOpen.make({ open }))
    },
    ClickedMember: ($, { memberId, y }) => $.evolve({ ui: (u) => ({ ...u, memberCard: { id: memberId, y } }) }),
    HoveredSender: ($, { memberId, x, y }) => {
      const u = $.model.ui
      const token = u.senderHover + 1
      const shown = u.memberCard?.id === memberId && u.memberCard.x !== undefined
      const next = $.evolve({ ui: { ...u, senderHover: token } })
      return shown ? next : next.run(C.SenderHoverDelay.make({ token, memberId, x, y, ms: 450 }))
    },
    LeftSender: ($) => {
      const token = $.model.ui.senderHover + 1
      return $.evolve({ ui: (u) => ({ ...u, senderHover: token }) }).run(
        C.SenderHoverDelay.make({ token, memberId: "", x: 0, y: 0, ms: 250 }),
      )
    },
    EnteredSenderCard: ($) => $.evolve({ ui: (u) => ({ ...u, senderHover: u.senderHover + 1 }) }),
    ElapsedSenderHover: ($, { token, memberId, x, y }) => {
      const u = $.model.ui
      if (token !== u.senderHover) return $.model
      if (memberId !== "") return $.evolve({ ui: { ...u, memberCard: { id: memberId, x, y } } })
      return u.memberCard?.x === undefined ? $.model : $.evolve({ ui: { ...u, memberCard: null } })
    },
    ClickedProfile: ($, { memberId }) => {
      const next = $.evolve({
        ui: (u) => ({ ...u, memberCard: null, senderHover: u.senderHover + 1, sheet: Sheet.Profile({ id: memberId }) }),
      })
      // Someone else's Bot that runs on people's computers: my own setup shows in its profile.
      const bot = botById($.model, memberId)
      return bot && mayRunOnMyComputer(bot, $.model.store.me?.person.id)
        ? next.run(C.LoadRunner.make({ botId: bot.id }))
        : next
    },
    ClickedViewMemberPhoto: ($, { memberId }) => {
      const row = memberRow($.model, memberId)
      const x = row?.kind === "person" ? row.p.person : row?.b.bot
      const key = x && photoKey(x)
      return key ? $.evolve({ ui: (u) => ({ ...u, sheet: Sheet.PhotoView({ key, name: x.displayName }) }) }) : $.model
    },
    ClosedMemberCard: ($) => $.evolve({ ui: (u) => ({ ...u, memberCard: null }) }),
    ClickedRemoveMember: ($, { memberId }) => {
      const room = openRoom($.model)
      const groupId = room?.conversation.groupId
      const row = memberRow($.model, memberId)
      if (!groupId || !row || !canRemoveMember($.model, groupId, memberId)) return $.model
      const name = row.kind === "person" ? row.p.person.displayName : row.b.bot.displayName
      return $.evolve({
        ui: (u) => ({ ...u, rowMenu: null, memberCard: null, sheet: Sheet.RemoveMember({ groupId, memberId, name }) }),
      })
    },
    ConfirmedRemoveMember: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "RemoveMember") return $.model
      const r = once(
        $.model,
        Busy.removeMember,
        C.RemoveMember.make({ groupId: sheet.groupId, memberId: sheet.memberId }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    // The server's MemberChanged drops them from the Group and reloads its rooms.
    RemovedMember: ($) => {
      const model = done($.model, Busy.removeMember)
      const sheet = model.ui.sheet?._tag === "RemoveMember" ? null : model.ui.sheet
      return $.set({ ...model, ui: { ...model.ui, sheet } })
    },
    ClickedMentionMember: ($, { handle }) => {
      const id = openConversationId($.model)
      if (!id) return $.model
      const draft = $.model.ui.drafts[id] ?? ""
      const model = changeDraft($.model, id, `${draft}${draft === "" || /\s$/.test(draft) ? "" : " "}@${handle} `)
      return $.set({ ...model, ui: { ...model.ui, rowMenu: null, memberCard: null, membersPeek: false } }).run(
        C.FocusComposer.make({ pane: "main" }),
      )
    },
    OpenedSearch: ($) => {
      const id = openConversationId($.model)
      if (!id) return $.model
      const s = $.model.ui.search
      return $.evolve({
        ui: (u) => ({
          ...u,
          search:
            s?.conversationId === id
              ? { ...s, open: true }
              : { conversationId: id, query: "", results: null, open: true },
        }),
      })
    },
    ChangedSearch: ($, { value }) => {
      const id = openConversationId($.model)
      if (!id) return $.model
      const query = value.trim()
      const search = { conversationId: id, query: value, results: null, open: true }
      return query.length >= 2
        ? $.evolve({ ui: (u) => ({ ...u, search }) }).run(C.SearchMessages.make({ conversationId: id, query }))
        : $.evolve({ ui: (u) => ({ ...u, search }) })
    },
    // Phones close the field; desktop keeps the words and hides the results.
    ClosedSearch: ($) =>
      $.evolve({
        ui: (u) => ({ ...u, search: $.model.mobile || !u.search ? null : { ...u.search, open: false } }),
      }),
    LoadedSearch: ($, { conversationId, query, results }) => {
      const s = $.model.ui.search
      // An answer for words since changed, or another chat, is dropped.
      if (!s || s.conversationId !== conversationId || s.query.trim() !== query) return $.model
      const p = withPhotos({ ...$.model, ui: { ...$.model.ui, search: { ...s, results } } })
      return $.set(p.model).run(...p.cmds)
    },
    // A thread reply opens its thread; a main-flow message scrolls into view, loading older pages to reach it.
    ClickedSearchResult: ($, { messageId }) => {
      const s = $.model.ui.search
      const m = s?.results?.find((x) => x.id === messageId)
      if (!s || !m) return $.model
      const ui = { ...$.model.ui, search: $.model.mobile ? null : { ...s, open: false } }
      if (m.threadRootId !== null && !m.alsoSentToRoom) {
        const rootId = m.threadRootId
        return $.set({
          ...$.model,
          ui: { ...ui, threadRootId: rootId, menuFor: null, memberCard: null, senderHover: ui.senderHover + 1 },
        }).run(C.OpenThread.make({ rootId }), C.RevealMessage.make({ messageId, pane: "thread" }))
      }
      const list = $.model.store.messages[m.conversationId] ?? []
      const oldest = list[0]?.seq ?? Number.MAX_SAFE_INTEGER
      const load = list.some((x) => x.id === messageId)
        ? []
        : [C.LoadUntil.make({ conversationId: m.conversationId, seq: m.seq, beforeSeq: oldest })]
      return $.set({ ...$.model, ui: { ...ui, threadRootId: $.model.mobile ? null : ui.threadRootId } }).run(
        ...load,
        C.RevealMessage.make({ messageId, pane: "main" }),
      )
    },
    ClickedOpenBotChat: ($, { botId }) => $.run(C.OpenBotChat.make({ botId })),
    OpenedConversation: ($, { conversationId }) =>
      $.set(done($.model, Busy.createBot))
        .evolve({ ui: (u) => ({ ...u, newOpen: false, newQuery: "", newResults: [], newPicked: [], selecting: null }) })
        .run(go(Nav.Conversation.push({ params: { conversationId } }))),

    // ---- bots and approvals ---------------------------------------------------------------
    ClickedDecide: ($, { approvalId, decision }) => {
      const r = once($.model, Busy.decide(approvalId), C.Decide.make({ approvalId, decision }))
      return $.set(r.model).run(...r.cmds)
    },
    Decided: ($, { approval }) =>
      $.set(done($.model, Busy.decide(approval.id))).evolve({
        store: (s) => ({ ...s, approvals: { ...s.approvals, [approval.id]: approval } }),
        ui: (u) => {
          const { [approval.id]: _, ...answering } = u.answering
          return { ...u, answering }
        },
      }),
    PickedAnswer: ($, { approvalId, questionId, value }) => {
      const q = $.model.store.approvals[approvalId]?.questions?.find((x) => x.id === questionId)
      if (!q) return $.model
      return $.evolve({
        ui: (u) => {
          const draft = u.answering[approvalId] ?? {}
          return {
            ...u,
            answering: {
              ...u.answering,
              [approvalId]: { ...draft, [questionId]: pickAnswer(q, draft[questionId], value) },
            },
          }
        },
      })
    },
    TypedAnswer: ($, { approvalId, questionId, text }) => {
      const q = $.model.store.approvals[approvalId]?.questions?.find((x) => x.id === questionId)
      if (!q) return $.model
      return $.evolve({
        ui: (u) => {
          const draft = u.answering[approvalId] ?? {}
          return {
            ...u,
            answering: {
              ...u.answering,
              [approvalId]: { ...draft, [questionId]: typeAnswer(q, draft[questionId], text) },
            },
          }
        },
      })
    },
    SubmittedAnswers: ($, { approvalId }) => {
      const questions = $.model.store.approvals[approvalId]?.questions
      const answers = questions ? answersOf(questions, $.model.ui.answering[approvalId]) : null
      if (!answers) return $.model
      const r = once($.model, Busy.decide(approvalId), C.Answer.make({ approvalId, answers }))
      return $.set(r.model).run(...r.cmds)
    },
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

    // ---- me ----------------------------------------------------------------------------
    ChangedStatusField: ($, { field, value }) =>
      $.evolve({ ui: (u) => ({ ...u, status: { ...u.status, [field]: value } }) }),
    ChangedClearAfter: ($, { value }) =>
      $.evolve({ ui: (u) => ({ ...u, status: { ...u.status, clearAfter: value } }) }),
    SubmittedStatus: ($) => $.run(C.SetStatus.make({ ...$.model.ui.status, clear: false })),
    ClickedClearStatus: ($) =>
      $.evolve({
        ui: (u) => ({
          ...u,
          accountMenu: false,
          sheet: noStatusSheet(u.sheet),
          status: { emoji: "", text: "", clearAfter: "never", dnd: $.model.store.me?.status.dnd ?? false },
        }),
      }).run(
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
      return $.evolve({ ui: (u) => ({ ...u, accountMenu: false }) }).run(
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
      const toast = withToast(
        {
          ...$.model,
          store: { ...$.model.store, me: me ? { ...me, status } : me },
          ui: {
            ...$.model.ui,
            sheet: noStatusSheet($.model.ui.sheet),
            status: { emoji: "", text: "", clearAfter: "never", dnd: status.dnd },
          },
        },
        t("me.statusUpdated"),
      )
      return $.set(toast.model).run(...toast.cmds)
    },
    ToggledAccountMenu: ($) =>
      $.model.ui.accountMenu
        ? $.evolve({ ui: (u) => ({ ...u, accountMenu: false }) })
        : $.evolve({ ui: (u) => ({ ...u, accountMenu: true }) }).run(C.FocusMenuItem.make({ step: 0 })),
    ClosedAccountMenu: ($) => $.evolve({ ui: (u) => ({ ...u, accountMenu: false }) }),
    MovedMenuFocus: ($, { step }) => $.run(C.FocusMenuItem.make({ step })),
    ClickedSetStatus: ($) =>
      $.evolve({ ui: (u) => ({ ...u, accountMenu: false, sheet: Sheet.Status(), status: statusDraft($.model) }) }),
    PickedStatusPreset: ($, { emoji, text, clearAfter, dnd }) =>
      $.evolve({ ui: (u) => ({ ...u, status: { emoji, text, clearAfter, dnd: dnd || u.status.dnd } }) }),
    ToggledStatusDnd: ($) => $.evolve({ ui: (u) => ({ ...u, status: { ...u.status, dnd: !u.status.dnd } }) }),
    ChangedTheme: ($, { theme }) =>
      $.evolve({ ui: (u) => ({ ...u, theme }) }).run(C.ApplyTheme.make({ mode: theme, theme: $.model.ui.chatTheme })),
    ChangedChatTheme: ($, { theme }) =>
      $.evolve({ ui: (u) => ({ ...u, chatTheme: theme, themeError: null }) }).run(
        C.ApplyTheme.make({ mode: $.model.ui.theme, theme }),
      ),
    PickedWallpaper: ($, { wallpaper }) => {
      const { wallpaper: _, ...rest } = $.model.ui.chatTheme
      const theme = customTheme($.model.ui.chatTheme, { ...rest, ...(wallpaper && { wallpaper }) })
      const next = $.evolve({ ui: (u) => ({ ...u, chatTheme: theme, wallpaperImage: null, wallpaperError: null }) })
      return $.model.ui.wallpaperImage
        ? next.run(C.ApplyTheme.make({ mode: $.model.ui.theme, theme }), C.SaveWallpaperImage.make({ image: null }))
        : next.run(C.ApplyTheme.make({ mode: $.model.ui.theme, theme }))
    },
    PickedWallpaperImage: ($, { files }) =>
      files[0]
        ? $.evolve({ ui: (u) => ({ ...u, wallpaperError: null }) }).run(C.LoadWallpaperImage.make({ file: files[0] }))
        : $.model,
    LoadedWallpaperImage: ($, { image }) =>
      $.evolve({ ui: (u) => ({ ...u, wallpaperImage: image, wallpaperError: null }) }).run(
        C.SaveWallpaperImage.make({ image }),
      ),
    FailedWallpaperImage: ($, { reason }) => $.evolve({ ui: (u) => ({ ...u, wallpaperError: reason }) }),
    RemovedWallpaperImage: ($) =>
      $.evolve({ ui: (u) => ({ ...u, wallpaperImage: null, wallpaperError: null }) }).run(
        C.SaveWallpaperImage.make({ image: null }),
      ),
    ChangedSystemScheme: ($, { dark }) =>
      $.model.ui.theme === "system"
        ? $.evolve({ dark }).run(C.ApplyTheme.make({ mode: "system", theme: $.model.ui.chatTheme }))
        : $.evolve({ dark }),
    ToggledThemePaste: ($) =>
      $.evolve({ ui: (u) => ({ ...u, themePaste: u.themePaste === null ? "" : null, themeError: null }) }),
    ChangedThemePaste: ($, { value }) => $.evolve({ ui: (u) => ({ ...u, themePaste: value, themeError: null }) }),
    SubmittedThemePaste: ($) => {
      const theme = parseTheme($.model.ui.themePaste ?? "")
      if (Option.isNone(theme))
        return $.evolve({
          ui: (u) => ({ ...u, themeError: t("themeNotJson") }),
        })
      return $.evolve({ ui: (u) => ({ ...u, chatTheme: theme.value, themePaste: null, themeError: null }) }).run(
        C.ApplyTheme.make({ mode: $.model.ui.theme, theme: theme.value }),
      )
    },
    ChangedProfileName: ($, { value }) => $.evolve({ ui: (u) => ({ ...u, profileName: value, profileError: null }) }),
    ChangedProfileHandle: ($, { value }) =>
      $.evolve({ ui: (u) => ({ ...u, profileHandle: botHandleInput(value), handleError: null }) }),
    /** Saves the name and, when changed, the @handle in one call. */
    SubmittedProfileName: ($) => {
      const me = $.model.store.me
      if (!me) return $.model
      const name = ($.model.ui.profileName ?? me.person.displayName).trim()
      const handle = $.model.ui.profileHandle ?? me.person.handle
      if (name === me.person.displayName && handle === me.person.handle) return $.model
      if (name === "" || name.length > 60)
        return $.evolve({ ui: (u) => ({ ...u, profileError: t("mySettings.nameLength") }) })
      if (!isBotHandle(handle)) return $.evolve({ ui: (u) => ({ ...u, handleError: t("mySettings.handleRule") }) })
      const r = once(
        { ...$.model, ui: { ...$.model.ui, profileError: null, handleError: null } },
        Busy.saveProfile,
        C.UpdateProfile.make(handle === me.person.handle ? { displayName: name } : { displayName: name, handle }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    SavedProfile: ($, { person }) => {
      const model = done($.model, Busy.saveProfile)
      const p = withPhotos({
        ...model,
        store: applyLive(
          model.store,
          { _tag: "PersonChanged", person },
          { openConversationId: openConversationId(model) },
        ),
        ui: { ...model.ui, profileError: null, profileName: null, profileHandle: null, handleError: null },
      })
      return $.set(p.model).run(...p.cmds)
    },
    FailedProfile: ($, { reason }) =>
      $.set(done($.model, Busy.saveProfile)).evolve({ ui: (u) => ({ ...u, profileError: reason }) }),
    FailedProfileHandle: ($, { reason }) =>
      $.set(done($.model, Busy.saveProfile)).evolve({ ui: (u) => ({ ...u, handleError: reason }) }),
    ToggledPhotoMenu: ($) => $.evolve({ ui: (u) => ({ ...u, photoMenu: !u.photoMenu }) }),
    ClosedPhotoMenu: ($) => $.evolve({ ui: (u) => ({ ...u, photoMenu: false }) }),
    ClickedViewPhoto: ($) => {
      const me = $.model.store.me
      const key = me && photoKey(me.person)
      return $.evolve({
        ui: (u) => ({
          ...u,
          photoMenu: false,
          sheet: key ? Sheet.PhotoView({ key, name: me.person.displayName }) : u.sheet,
        }),
      })
    },
    ClickedViewBotPhoto: ($, { botId }) => {
      const bot = $.model.store.bots.find((b) => b.bot.id === botId)?.bot
      const key = bot && photoKey(bot)
      return $.evolve({
        ui: (u) => ({ ...u, photoMenu: false, sheet: key ? Sheet.PhotoView({ key, name: bot.displayName }) : u.sheet }),
      })
    },
    ClickedChangePassword: ($) =>
      $.evolve({ ui: (u) => ({ ...u, password: emptyPassword, sheet: Sheet.ChangePassword() }) }),
    ChangedPasswordField: ($, { field, value }) =>
      $.evolve({ ui: (u) => ({ ...u, password: { ...u.password, [field]: value, error: null } }) }),
    SubmittedPassword: ($) => {
      const pw = $.model.ui.password
      const error =
        pw.current === ""
          ? t("enterCurrentPassword")
          : pw.next.length < 8
            ? t("mySettings.passwordShort")
            : pw.next !== pw.confirm
              ? t("mySettings.passwordMismatch")
              : null
      if (error) return $.evolve({ ui: (u) => ({ ...u, password: { ...u.password, error } }) })
      const r = once($.model, Busy.changePassword, C.ChangePassword.make({ current: pw.current, next: pw.next }))
      return $.set(r.model).run(...r.cmds)
    },
    ChangedPassword: ($) => {
      const model = done($.model, Busy.changePassword)
      const toasted = withToast(
        {
          ...model,
          ui: {
            ...model.ui,
            password: emptyPassword,
            sheet: model.ui.sheet?._tag === "ChangePassword" ? null : model.ui.sheet,
          },
        },
        t("mySettings.passwordChanged"),
      )
      return $.set(toasted.model).run(...toasted.cmds, C.LoadSessions.make())
    },
    FailedPassword: ($, { reason }) =>
      $.set(done($.model, Busy.changePassword)).evolve({
        ui: (u) => ({ ...u, password: { ...u.password, error: reason } }),
      }),
    LoadedSessions: ($, { sessions }) => $.evolve({ ui: (u) => ({ ...u, sessions }) }),
    ClickedRevokeSession: ($, { sessionId }) =>
      $.model.ui.sessions?.find((x) => x.id === sessionId)?.current
        ? $.run(C.SignOut.make())
        : $.run(C.RevokeSession.make({ sessionId })),
    ClickedRevokeOtherSessions: ($) => $.run(C.RevokeOtherSessions.make()),
    ChangedLocale: ($, { locale }) => $.evolve({ ui: (u) => ({ ...u, locale }) }).run(C.ApplyLocale.make({ locale })),
    LoadedMePage: ($, { connectors, bots }) => {
      const b = $.model.ui.bot
      const connectorId = b.connectorId || connectors[0]?.id || ""
      const needProjects = connectorId !== "" && !$.model.store.projects[connectorId]
      const needModels = connectorId !== "" && !$.model.store.models[connectorId]
      const s = $.model.store
      const u = $.model.ui
      const p = withPhotos({
        ...$.model,
        store: {
          ...s,
          connectors,
          bots,
          botStatus: { ...s.botStatus, ...Object.fromEntries(bots.map((x) => [x.bot.id, x.status])) },
        },
        ui: {
          ...u,
          bot: { ...u.bot, connectorId },
          // The link was used: the new computer is in the list, so the command can go.
          link: connectors.some((c) => !s.connectors.some((k) => k.id === c.id)) ? null : u.link,
        },
      })
      return $.set(p.model).run(
        ...(needProjects ? [C.LoadProjects.make({ connectorId })] : []),
        ...(needModels ? [C.LoadModels.make({ connectorId })] : []),
        ...p.cmds,
      )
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
    ClickedCopyLink: ($, { href }) => $.run(C.CopyLink.make({ href })),
    Copied: ($) => {
      const toast = withToast({ ...$.model, ui: { ...$.model.ui, copied: true } }, t("common.copied"))
      return $.set(toast.model).run(...toast.cmds, C.ResetCopied.make())
    },
    ClickedRevoke: ($, { connectorId }) => {
      const name = $.model.store.connectors.find((c) => c.id === connectorId)?.name ?? t("thisComputer")
      return $.evolve({ ui: (u) => ({ ...u, sheet: Sheet.ConfirmRevoke({ connectorId, name }) }) })
    },
    ConfirmedRevoke: ($, { connectorId }) =>
      $.evolve({ ui: (u) => ({ ...u, sheet: null }) }).run(C.Revoke.make({ connectorId })),
    TickedConnectors: ($) => $.run(C.LoadMePage.make()),
    Revoked: ($) => $.run(C.LoadMePage.make()),
    ClickedBotSettings: ($, { botId }) => {
      const bot = $.model.store.bots.find((b) => b.bot.id === botId)?.bot
      if (!bot) return $.model
      const { displayName, replyIn, chatMode, guestAccess, runtimeMode, model } = bot
      return $.evolve({
        ui: (u) => ({
          ...u,
          sheet: Sheet.BotSettings({ botId, displayName, replyIn, chatMode, guestAccess, runtimeMode, model }),
        }),
      }).run(
        C.LoadRules.make({ botId }),
        ...($.model.store.models[bot.connectorId] ? [] : [C.LoadModels.make({ connectorId: bot.connectorId })]),
      )
    },
    ChangedBotSetting: ($, { field, value }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "BotSettings") return $.model
      return $.evolve({
        ui: (u) => ({
          ...u,
          sheet:
            field === "replyIn"
              ? { ...sheet, replyIn: replyInValue(value) }
              : field === "chatMode"
                ? { ...sheet, chatMode: value === "single" ? "single" : "threads" }
                : field === "guestAccess"
                  ? { ...sheet, guestAccess: guestAccessValue(value) }
                  : field === "displayName"
                    ? { ...sheet, displayName: value }
                    : {
                        ...sheet,
                        ...runSetting(
                          $.model.store,
                          $.model.store.bots.find((b) => b.bot.id === sheet.botId)?.bot.connectorId ?? "",
                          field,
                          value,
                        ),
                      },
        }),
      })
    },
    SubmittedBotSettings: ($) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "BotSettings" || sheet.displayName.trim() === "") return $.model
      return $.run(
        C.UpdateBot.make({
          botId: sheet.botId,
          displayName: sheet.displayName.trim(),
          replyIn: sheet.replyIn,
          chatMode: sheet.chatMode,
          guestAccess: sheet.guestAccess,
          runtimeMode: sheet.runtimeMode,
          model: sheet.model,
        }),
      )
    },
    ClickedNewConversation: ($, { conversationId }) =>
      $.run(C.NewConversation.make({ conversationId }), C.FocusComposer.make({ pane: "main" })),
    ToggledBotDrawer: ($) => $.evolve({ ui: (u) => ({ ...u, botDrawer: !u.botDrawer }) }),
    ChangedBotThreadsQuery: ($, { value }) =>
      $.evolve({ ui: (u) => ({ ...u, botThreads: { ...u.botThreads, query: value } }) }),
    ClickedBotThread: ($, { rootId }) =>
      $.evolve({
        store: (s) => markThreadReadLocal(s, rootId),
        ui: (u) => ({
          ...u,
          threadRootId: rootId,
          threadMenu: false,
          threadRename: null,
          menuFor: null,
          emoji: null,
          botDrawer: false,
        }),
      }).run(
        C.OpenThread.make({ rootId }),
        ...($.model.store.threadUnread[rootId] ? [go(C.MarkThreadRead.make({ rootId }))] : []),
      ),
    SavedBot: ($) => {
      const toast = withToast({ ...$.model, ui: { ...$.model.ui, sheet: null } }, t("botSettings.saved"))
      return $.set(toast.model).run(...toast.cmds, C.LoadMePage.make())
    },
    DeletedBot: ($) => {
      const toast = withToast({ ...$.model, ui: { ...$.model.ui, sheet: null } }, t("botSettings.deleted"))
      return $.set(toast.model).run(...toast.cmds, C.LoadMePage.make())
    },
    LoadedRules: ($, { botId, rules }) => $.evolve({ store: (s) => ({ ...s, rules: { ...s.rules, [botId]: rules } }) }),
    PickedAccountPhoto: ($, { botId, files: [file] }) =>
      file
        ? $.evolve({ ui: (u) => ({ ...u, photoError: null, photoMenu: false }) }).run(
            C.SetAccountPhoto.make({ botId, file }),
          )
        : $.model,
    ClickedRemoveAccountPhoto: ($, { botId }) =>
      $.evolve({ ui: (u) => ({ ...u, photoError: null, photoMenu: false }) }).run(
        C.SetAccountPhoto.make({ botId, file: null }),
      ),
    SavedMyPhoto: ($, { person }) => {
      const p = withPhotos(withAccount($.model, { person }))
      return $.set(p.model).run(...p.cmds)
    },
    SavedBotPhoto: ($, { bot }) => {
      const p = withPhotos(withAccount($.model, { bot }))
      return $.set(p.model).run(...p.cmds)
    },
    FailedAccountPhoto: ($, { botId, reason }) => $.evolve({ ui: (u) => ({ ...u, photoError: { botId, reason } }) }),
    ClickedRemoveRule: ($, { botId, ruleId }) => $.run(C.RemoveRule.make({ botId, ruleId })),
    ClickedDeleteBot: ($, { botId }) => $.run(C.DeleteBot.make({ botId })),

    // ---- Bot access (SPEC permissions §C, §D) ----------------------------------------------------
    ChangedBotTab: ($, { tab }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "BotSettings") return $.model
      const next = $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, tab } }) })
      return tab === "access"
        ? next.run(C.LoadGrants.make({ botId: sheet.botId }), C.LoadRequests.make())
        : tab === "activity"
          ? next.run(C.LoadActivity.make({ botId: sheet.botId, before: null }))
          : next
    },
    ChangedRecipe: ($, { field, value }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "BotSettings") return $.model
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, [field]: value } }) })
    },
    SubmittedRecipe: ($) => {
      const sheet = $.model.ui.sheet
      const bot = sheet?._tag === "BotSettings" ? botById($.model, sheet.botId) : undefined
      if (sheet?._tag !== "BotSettings" || !bot) return $.model
      const r = once(
        $.model,
        Busy.saveRecipe,
        C.PatchBot.make({
          ...botBase(bot),
          soul: sheet.soul ?? bot.soul,
          instructions: sheet.instructions ?? bot.instructions,
          toast: t("recipe.saved"),
          busy: Busy.saveRecipe,
        }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    ChangedBotAccess: ($, { botId, field, value }) => {
      const bot = botById($.model, botId)
      if (!bot) return $.model
      const patch = accessPatch(field, value)
      if (!patch) return $.model
      // Shown at once; the saved Bot replaces it (or a failure puts the old one back on the next load).
      const optimistic = withAccount($.model, { bot: { ...bot, ...patch } })
      return $.set(optimistic).run(C.PatchBot.make({ ...botBase(bot), ...patch }))
    },
    PatchedBot: ($, { bot, toast }) => {
      let model = done(withAccount($.model, { bot }), Busy.saveRecipe)
      const sheet = model.ui.sheet
      if (sheet?._tag === "BotSettings" && sheet.botId === bot.id) {
        const { soul: _s, instructions: _i, ...rest } = sheet
        model = { ...model, ui: { ...model.ui, sheet: { ...rest, guestAccess: bot.guestAccess } } }
      }
      if (!toast) return $.set(model)
      const r = withToast(model, toast)
      return $.set(r.model).run(...r.cmds)
    },
    LoadedGrants: ($, { botId, grants }) => $.evolve({ store: (s) => withGrants(s, botId, grants) }),
    GotGrant: ($, { grant }) => $.evolve({ store: (s) => withGrant(s, grant) }),
    RemovedGrant: ($, { botId, subjectKind, subjectId }) =>
      $.evolve({ store: (s) => withoutGrant(s, botId, subjectKind, subjectId) }),
    ChangedGrantQuery: ($, { value }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "BotSettings") return $.model
      const next = $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, grantQuery: value } }) })
      return value.trim() === "" ? next : next.run(C.SearchGrantPeople.make({ query: value.trim() }))
    },
    LoadedGrantPeople: ($, { query, people }) => {
      const sheet = $.model.ui.sheet
      if (sheet?._tag !== "BotSettings" || (sheet.grantQuery ?? "").trim() !== query) return $.model
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...sheet, grantPeople: people } }) })
    },
    PickedGrant: ($, { botId, subjectKind, subjectId, level }) => {
      const sheet = $.model.ui.sheet
      const cleared =
        sheet?._tag === "BotSettings"
          ? { ...$.model, ui: { ...$.model.ui, sheet: { ...sheet, grantQuery: "", grantPeople: [] } } }
          : $.model
      return $.set(cleared).run(C.SetGrant.make({ botId, subjectKind, subjectId, level }))
    },
    ClickedRemoveGrant: ($, { botId, subjectKind, subjectId }) =>
      $.run(C.RemoveGrant.make({ botId, subjectKind, subjectId })),
    LoadedRequests: ($, { requests }) => $.evolve({ store: (s) => withRequests(s, requests) }),
    ClickedAnswerRequest: ($, { requestId, answer }) => {
      const r = once($.model, Busy.answer(requestId), C.AnswerRequest.make({ requestId, answer }))
      return $.set(r.model).run(...r.cmds)
    },
    AnsweredRequest: ($, { request }) => {
      const model = done({ ...$.model, store: withAnswered($.model.store, request) }, Busy.answer(request.id))
      // "Always allow" added a grant: the Access tab shows it.
      const sheet = model.ui.sheet
      return request.state === "always" && sheet?._tag === "BotSettings"
        ? $.set(model).run(C.LoadGrants.make({ botId: sheet.botId }))
        : $.set(model)
    },
    StaleRequest: ($, { requestId }) => {
      const r = withToast(done($.model, Busy.answer(requestId)), t("request.answered"))
      return $.set(r.model).run(...r.cmds, C.LoadRequests.make())
    },
    LoadedActivity: ($, { botId, page, more }) => {
      const sheet = $.model.ui.sheet
      return $.evolve({
        store: (s) => withActivity(s, botId, page, more),
        ui: (u) =>
          sheet?._tag === "BotSettings" && sheet.botId === botId
            ? { ...u, sheet: { ...sheet, activityEnd: page.length < ACTIVITY_PAGE } }
            : u,
      })
    },
    ClickedMoreActivity: ($, { botId }) => {
      const last = botActivityOf($.model.store, botId).at(-1)
      return last ? $.run(C.LoadActivity.make({ botId, before: last.startedAt })) : $.model
    },
    LoadedRunner: ($, { botId, runner, toast }) => {
      let model: ModelT = done({ ...$.model, store: withRunner($.model.store, botId, runner) }, Busy.saveRunner)
      if (runner || $.model.ui.runner?.botId === botId) model = { ...model, ui: { ...model.ui, runner: null } }
      if (!toast) return $.set(model)
      const r = withToast(model, toast)
      return $.set(r.model).run(...r.cmds)
    },
    OpenedRunner: ($, { botId }) => {
      const bot = botById($.model, botId)
      const have = myRunnerOf($.model.store, botId)
      const computers = recipeCapableConnectors($.model.store)
      const connectorId = have?.connectorId ?? computers[0]?.id ?? ""
      const draft: RunnerDraft = {
        botId,
        connectorId,
        projectId: have?.t3ProjectId ?? "",
        model: have?.model ? modelKey(have.model) : "",
        runtimeMode: have?.runtimeMode ?? bot?.runtimeMode ?? "approval-required",
      }
      return $.evolve({ ui: (u) => ({ ...u, runner: draft }) }).run(...loadComputer($.model, connectorId))
    },
    ClosedRunner: ($) => $.evolve({ ui: (u) => ({ ...u, runner: null }) }),
    ChangedRunner: ($, { field, value }) => {
      const draft = $.model.ui.runner
      if (!draft) return $.model
      const next: RunnerDraft =
        field === "connectorId"
          ? { ...draft, connectorId: value, projectId: "", model: "" }
          : field === "runtimeMode"
            ? { ...draft, runtimeMode: RUNTIME_MODES.find((m) => m === value) ?? draft.runtimeMode }
            : { ...draft, [field]: value }
      return $.evolve({ ui: (u) => ({ ...u, runner: next }) }).run(
        ...(field === "connectorId" ? loadComputer($.model, value) : []),
      )
    },
    SubmittedRunner: ($) => {
      const d = $.model.ui.runner
      if (!d || d.connectorId === "") return $.model
      const bot = botById($.model, d.botId)
      const computer = $.model.store.connectors.find((c) => c.id === d.connectorId)?.name ?? ""
      const r = once(
        $.model,
        Busy.saveRunner,
        C.SetRunner.make({
          botId: d.botId,
          connectorId: d.connectorId,
          projectId: d.projectId === "" ? null : d.projectId,
          model: $.model.store.models[d.connectorId]?.find((x) => modelKey(x.selection) === d.model)?.selection ?? null,
          runtimeMode: d.runtimeMode,
          toast: t("runner.saved", { handle: iso(`@${bot?.handle ?? ""}`), computer: iso(computer) }),
        }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    ClickedRemoveRunner: ($, { botId }) => $.run(C.RemoveRunner.make({ botId })),

    // ---- new ---------------------------------------------------------------------------
    ClickedNew: ($, { kind }) =>
      $.evolve({ ui: (u) => ({ ...u, newOpen: true, newKind: kind ?? u.newKind }) }).run(C.LoadMePage.make()),
    ClosedNew: ($) => $.evolve({ ui: (u) => ({ ...u, newOpen: false }) }),
    ChangedNewKind: ($, { kind }) => $.evolve({ ui: (u) => ({ ...u, newKind: kind, newPicked: [] }) }),
    ChangedNewQuery: ($, { value }) =>
      value.trim().length >= 2
        ? $.evolve({ ui: (u) => ({ ...u, newQuery: value }) }).run(C.SearchPeople.make({ query: value.trim() }))
        : $.evolve({ ui: (u) => ({ ...u, newQuery: value, newResults: [] }) }),
    LoadedPeople: ($, { query, people }) => {
      if (query !== $.model.ui.newQuery.trim()) return $.model
      const p = withPhotos({ ...$.model, ui: { ...$.model.ui, newResults: people } })
      return $.set(p.model).run(...p.cmds)
    },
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
        firstRoomName: isRoomName(u.newRoomName) ? u.newRoomName.trim() : "general",
        memberIds: u.newPicked.map((p) => p.person.id),
      })
      const r = once($.model, Busy.createGroup, create)
      return $.set(r.model).run(...r.cmds)
    },
    // ---- contacts, privacy and blocking (SPEC permissions §B) ----
    LoadedContacts: ($, { people }) => $.evolve({ store: (s) => loadContacts(s, people, true) }),
    ChangedContactsQuery: ($, { value }) => $.evolve({ ui: (u) => ({ ...u, contactsQuery: value }) }),
    ClickedEditContact: ($, { personId }) => {
      const p = personById($.model.store, personId)
      if (!p) return $.model
      const adding = !isContact($.model.store, personId)
      const name = p.person.contact?.name ?? p.person.displayName
      return $.evolve({
        ui: (u) => ({ ...u, memberCard: null, sheet: Sheet.EditContact({ personId, name, adding }) }),
      })
    },
    ChangedContactName: ($, { value }) => {
      const s = $.model.ui.sheet
      return s?._tag === "EditContact" ? $.evolve({ ui: (u) => ({ ...u, sheet: { ...s, name: value } }) }) : $.model
    },
    SubmittedContact: ($) => {
      const s = $.model.ui.sheet
      if (s?._tag !== "EditContact") return $.model
      const p = personById($.model.store, s.personId)
      const name = s.name.trim()
      const mine = name === "" || name === p?.person.displayName ? null : name
      return $.evolve({ ui: (u) => ({ ...u, sheet: null }) }).run(
        C.SaveContact.make({ personId: s.personId, name: mine, adding: s.adding }),
      )
    },
    SavedContact: ($, { people, added }) => {
      const model = { ...$.model, store: people.reduce(setContact, $.model.store) }
      const one = people.length === 1 ? people[0]! : null
      if (!added || !one) return $.set(model)
      const toast = withToast(model, t("contacts.added", { name: shownName(one.person) }))
      return $.set(toast.model).run(...toast.cmds)
    },
    ClickedRemoveContact: ($, { personId }) => {
      const p = personById($.model.store, personId)
      return p
        ? $.evolve({
            ui: (u) => ({
              ...u,
              memberCard: null,
              sheet: Sheet.ConfirmRemoveContact({ personId, name: shownName(p.person) }),
            }),
          })
        : $.model
    },
    ConfirmedRemoveContact: ($) => {
      const s = $.model.ui.sheet
      return s?._tag === "ConfirmRemoveContact"
        ? $.evolve({ ui: (u) => ({ ...u, sheet: null }) }).run(
            C.RemoveContact.make({ personId: s.personId, name: s.name }),
          )
        : $.model
    },
    RemovedContact: ($, { personId, name }) => {
      const toast = withToast(
        { ...$.model, store: dropContact($.model.store, personId) },
        t("contacts.removed", { name }),
      )
      return $.set(toast.model).run(...toast.cmds)
    },
    ClickedBlock: ($, { personId, block }) => {
      const p = personById($.model.store, personId)
      return p
        ? $.evolve({
            ui: (u) => ({
              ...u,
              memberCard: null,
              sheet: Sheet.ConfirmBlock({ personId, name: shownName(p.person), block }),
            }),
          })
        : $.model
    },
    ConfirmedBlock: ($) => {
      const s = $.model.ui.sheet
      if (s?._tag !== "ConfirmBlock") return $.model
      return $.evolve({ ui: (u) => ({ ...u, sheet: null }) }).run(
        s.block
          ? C.Block.make({ personIds: [s.personId], name: s.name })
          : C.Unblock.make({ personId: s.personId, name: s.name }),
      )
    },
    Blocked: ($, { people, name }) => {
      const model = { ...$.model, store: loadBlocked($.model.store, people, true) }
      if (name === null) return $.set(model)
      const toast = withToast(model, t("blocked.blocked", { name }))
      return $.set(toast.model).run(...toast.cmds)
    },
    Unblocked: ($, { personId, name }) => {
      const toast = withToast(
        { ...$.model, store: removeBlocked($.model.store, personId) },
        t("blocked.unblocked", { name }),
      )
      return $.set(toast.model).run(...toast.cmds)
    },
    LoadedBlocked: ($, { people }) => $.evolve({ store: (s) => loadBlocked(s, people, true) }),
    PickedPrivacyBase: ($, { key, base }) => {
      const rule = { ...privacyRule($.model.store, key), base }
      return $.evolve({ store: (s) => setPrivacy(s, { ...s.privacy, [key]: rule }) }).run(
        C.SetPrivacy.make({ key, rule }),
      )
    },
    ClickedRemoveException: ($, { key, list, personId }) => {
      const rule = withoutException(privacyRule($.model.store, key), list, personId)
      return $.evolve({ store: (s) => setPrivacy(s, { ...s.privacy, [key]: rule }) }).run(
        C.SetPrivacy.make({ key, rule }),
      )
    },
    ToggledReadReceipts: ($) => {
      const on = !$.model.store.privacy.readReceipts
      return $.evolve({ store: (s) => setPrivacy(s, { ...s.privacy, readReceipts: on }) }).run(
        C.SetReadReceipts.make({ on }),
      )
    },
    SavedPrivacy: ($, { settings }) => $.evolve({ store: (s) => setPrivacy(s, settings) }),
    ClickedPickPeople: ($, { target, key }) =>
      $.evolve({
        ui: (u) => ({ ...u, sheet: Sheet.PickPeople({ target, key, query: "", picked: [], found: [] }) }),
      }),
    ChangedPickerQuery: ($, { value }) => {
      const s = $.model.ui.sheet
      if (s?._tag !== "PickPeople") return $.model
      const next = $.evolve({ ui: (u) => ({ ...u, sheet: { ...s, query: value } }) })
      return value.trim().length >= 2 ? next.run(C.SearchPickerPeople.make({ query: value.trim() })) : next
    },
    FoundPickerPeople: ($, { query, people }) => {
      const s = $.model.ui.sheet
      return s?._tag === "PickPeople" && s.query.trim() === query
        ? $.evolve({ ui: (u) => ({ ...u, sheet: { ...s, found: people } }) })
        : $.model
    },
    ToggledPickedPerson: ($, { personId }) => {
      const s = $.model.ui.sheet
      if (s?._tag !== "PickPeople") return $.model
      const picked = s.picked.includes(personId) ? s.picked.filter((x) => x !== personId) : [...s.picked, personId]
      return $.evolve({ ui: (u) => ({ ...u, sheet: { ...s, picked } }) })
    },
    SubmittedPicker: ($) => {
      const s = $.model.ui.sheet
      if (s?._tag !== "PickPeople" || s.picked.length === 0) return $.model
      const closed = $.evolve({ ui: (u) => ({ ...u, sheet: null }) })
      switch (s.target) {
        case "contact":
          return closed.run(C.AddContacts.make({ personIds: s.picked }))
        case "block": {
          const one = s.picked.length === 1 ? personById($.model.store, s.picked[0]!) : null
          const found = s.found.find((p) => p.person.id === s.picked[0])
          const who = one ?? (s.picked.length === 1 ? found : null)
          return closed.run(C.Block.make({ personIds: s.picked, name: who ? shownName(who.person) : null }))
        }
        default: {
          if (!s.key) return closed
          const rule = withExceptions(privacyRule($.model.store, s.key), s.target, s.picked)
          const key = s.key
          return closed
            .evolve({ store: (st) => setPrivacy(st, { ...st.privacy, [key]: rule }) })
            .run(C.SetPrivacy.make({ key, rule }))
        }
      }
    },
    ToggledBlockedMessage: ($, { messageId }) =>
      $.evolve({
        ui: (u) => ({
          ...u,
          shownBlocked: u.shownBlocked.includes(messageId)
            ? u.shownBlocked.filter((x) => x !== messageId)
            : [...u.shownBlocked, messageId],
        }),
      }),
    ClickedToastInvite: ($, { groupId }) =>
      $.evolve({ ui: (u) => ({ ...u, toast: null, sheet: Sheet.AddMembers({ groupId, invite: null }) }) }).run(
        C.CreateInvite.make({ groupId }),
      ),
    OpenedGroup: ($, { groupId, skipped }) =>
      $.set(
        skipped
          ? withInviteToast(done($.model, Busy.createGroup, Busy.join), t("group.skipped", { count: skipped }), groupId)
          : done($.model, Busy.createGroup, Busy.join),
      )
        .evolve({
          ui: (u) => ({
            ...u,
            newOpen: false,
            newGroupName: "",
            newRoomName: "general",
            newPicked: [],
            newQuery: "",
            newResults: [],
          }),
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
              : field === "runtimeMode" || field === "model"
                ? { ...u.bot, ...runSetting($.model.store, u.bot.connectorId, field, v) }
                : { ...u.bot, [field]: v, ...(field === "connectorId" ? { projectId: "", model: null } : {}) },
        }),
      })
      return field === "connectorId" && v !== ""
        ? next.run(C.LoadProjects.make({ connectorId: v }), C.LoadModels.make({ connectorId: v }))
        : next
    },
    LoadedProjects: ($, { connectorId, projects }) =>
      $.evolve({ store: (s) => ({ ...s, projects: { ...s.projects, [connectorId]: projects } }) }),
    LoadedModels: ($, { connectorId, models }) =>
      $.evolve({ store: (s) => ({ ...s, models: { ...s.models, [connectorId]: models } }) }),
    SubmittedBot: ($) => {
      const b = $.model.ui.bot
      const projectId = b.projectId || $.model.store.projects[b.connectorId]?.[0]?.id || ""
      if (!b.connectorId || !projectId || !isBotHandle(b.handle) || b.displayName.trim() === "") {
        const toast = withToast($.model, botFormError())
        return $.set(toast.model).run(...toast.cmds)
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
          chatMode: b.chatMode,
          soul: b.soul,
          instructions: b.instructions,
          runtimeMode: b.runtimeMode,
          model: b.model,
        }),
      )
      return $.set(r.model).run(...r.cmds)
    },
    PickedBotTemplate: ($, { template }) => {
      const tpl = BOT_TEMPLATES.find((x) => x.id === template)
      return $.evolve({
        ui: (u) => ({
          ...u,
          bot: tpl
            ? {
                ...u.bot,
                template: tpl.id,
                soul: tpl.soul,
                instructions: tpl.instructions,
                runtimeMode: tpl.runtimeMode,
                chatMode: tpl.chatMode,
              }
            : { ...u.bot, template: "" },
        }),
      })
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
    HtmlSubscription.onMediaQuery("(prefers-color-scheme: dark)", (dark) => Message.ChangedSystemScheme({ dark })),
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
      settingsRoute(model.route) !== null &&
      model.ui.link !== null &&
      !model.ui.linkExpired &&
      Subscription.make(
        "connectors",
        Stream.tick("4 seconds").pipe(
          Stream.drop(1),
          Stream.map(() => Message.TickedConnectors()),
        ),
      ),
    HtmlSubscription.onMediaQuery("(prefers-reduced-motion: reduce)", (still) =>
      Message.ChangedReducedMotion({ still }),
    ),
    model.auth.celebrate !== null &&
      Subscription.make(
        "celebration",
        Stream.fromEffect(Effect.sleep(CELEBRATION_MS)).pipe(Stream.map(() => Message.EndedCelebration())),
      ),
    storyPlays(model) && HtmlSubscription.onAnimationFrame((delta) => Message.TickedStory({ delta })),
    HtmlSubscription.keySequences([
      { key: "Escape", message: Message.PressedEscape(), whileTyping: true },
      { key: "b", mod: true, message: Message.ToggledListPinned(), whileTyping: true },
      ...(model.boot === "signed-out" && model.auth.stage === "welcome"
        ? [
            { key: "ArrowLeft", message: Message.MovedStory({ by: dirOf(locale()) === "rtl" ? 1 : -1 }) },
            { key: "ArrowRight", message: Message.MovedStory({ by: dirOf(locale()) === "rtl" ? -1 : 1 }) },
            { key: " ", message: Message.ToggledStoryPause() },
          ]
        : []),
    ]),
  ],
  view,
})

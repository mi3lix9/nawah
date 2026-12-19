// Every side effect of the app. Each Command reads the NawahClient Reference,
// calls one or a few RPCs and answers with a Message. Failures become `Failed`.
import {
  Answers,
  ApprovalDecision,
  Invalid,
  MAX_PHOTO_BYTES,
  ModelSelection,
  ChatMode,
  PrivacyKey,
  PrivacyRule,
  ChatAccess,
  GrantLevel,
  GrantSubjectKind,
  GuestAccess,
  LevelCaps,
  ReplyIn,
  RequestAnswer,
  RunsOn,
  RuntimeMode,
  UseAccess,
} from "@nawah/contracts"
import type { Message as ChatMessage } from "@nawah/contracts"
import { Cause, Clock, Effect, Schema } from "effect"
import { Command } from "effect/ui"
import {
  ACTIVITY_PAGE,
  type ApiPayload,
  type ApiTag,
  type AuthFailed,
  bootstrap,
  type ClientFailure,
  customStatus,
  describeFailure,
  NawahClient,
  Offline,
  signUpRequest,
} from "@nawah/client"
import { encodeTheme, NawahTheme } from "@nawah/ui/theme"
import { writePref } from "../client/session.ts"
import { applyTheme } from "../platform/theme.ts"
import { applyWallpaperImage, downscale, fileProblem } from "../platform/wallpaper.ts"
import { Message } from "./messages.ts"
import { Busy, ClearAfter, LocalePref, Theme } from "./model.ts"
import { t } from "../i18n.ts"

/**
 * A defect (say, a payload the RPC client can't encode) would end the Command
 * without a Message and blank the app, so it becomes a typed failure here,
 * and every runner's own failure branch shows it.
 */
const call = <T extends ApiTag>(tag: T, payload: ApiPayload<T>) =>
  Effect.gen(function* () {
    const client = yield* NawahClient
    return yield* client.call(tag, payload)
  }).pipe(
    Effect.catchDefect((defect) =>
      Effect.logError(`${tag} died`, Cause.die(defect)).pipe(
        Effect.andThen(Effect.fail(new Offline({ message: t("common.error") }))),
      ),
    ),
  )

const orFailed = <A, E extends Parameters<typeof describeFailure>[0]>(
  effect: Effect.Effect<A, E>,
  f: (a: A) => Message,
  busy?: string,
) =>
  effect.pipe(
    Effect.match({
      onSuccess: f,
      onFailure: (e) => Message.Failed({ reason: describeFailure(e), ...(busy ? { busy } : {}) }),
    }),
  )

const Id = Schema.String

/** Loads what a route names; an id I can't see becomes `FailedLoad`, so the screen says Not found. */
const orMissing = <A>(id: string, effect: Effect.Effect<A, ClientFailure>, f: (a: A) => Message) =>
  effect.pipe(
    Effect.match({
      onSuccess: f,
      onFailure: (e) =>
        e._tag === "NotFound" || e._tag === "Forbidden"
          ? Message.FailedLoad({ id })
          : Message.Failed({ reason: describeFailure(e) }),
    }),
  )

// ---- session -------------------------------------------------------------------

export const Restore = Command.make("Restore", {}, () =>
  Effect.gen(function* () {
    const client = yield* NawahClient
    return Message.Restored({ person: yield* client.restore.pipe(Effect.orElseSucceed(() => null)) })
  }),
)

const authFailed = (e: AuthFailed) =>
  Message.FailedAuth(e.field ? { reason: e.message, field: e.field } : { reason: e.message })

export const SignIn = Command.make("SignIn", { args: { email: Schema.String, password: Schema.String } }, (args) =>
  Effect.gen(function* () {
    const client = yield* NawahClient
    return yield* client.signIn(args)
  }).pipe(
    Effect.match({
      onSuccess: (person) => Message.SignedIn({ person }),
      onFailure: authFailed,
    }),
  ),
)

export const SignUp = Command.make(
  "SignUp",
  { args: { email: Schema.String, password: Schema.String, handle: Schema.String, displayName: Schema.String } },
  (args) =>
    Effect.gen(function* () {
      const client = yield* NawahClient
      return yield* client.signUp(signUpRequest(args))
    }).pipe(
      Effect.match({
        onSuccess: (person) => Message.SignedIn({ person }),
        onFailure: authFailed,
      }),
    ),
)

export const SignOut = Command.make("SignOut", {}, () =>
  Effect.gen(function* () {
    const client = yield* NawahClient
    yield* client.signOut
    return Message.SignedOut()
  }),
)

/** Everything the shell needs after sign-in and after every reconnect. */
export const Bootstrap = Command.make("Bootstrap", {}, () => orFailed(bootstrap(call), (r) => Message.Bootstrapped(r)))

/** SPEC §8.3: keeps me online. A missed beat is harmless; the next one is 25 s away. */
export const Heartbeat = Command.make("Heartbeat", { args: { clientId: Id, idle: Schema.Boolean } }, (args) =>
  call("me.heartbeat", args).pipe(Effect.ignore, Effect.as(Message.Ignored())),
)

// ---- groups and conversations ----------------------------------------------------

export const OpenGroup = Command.make("OpenGroup", { args: { groupId: Id } }, ({ groupId }) =>
  orMissing(groupId, call("groups.get", { groupId: groupId as never }), (view) => Message.LoadedGroup({ view })),
)

export const OpenConversation = Command.make(
  "OpenConversation",
  { args: { conversationId: Id } },
  ({ conversationId }) =>
    orMissing(
      conversationId,
      Effect.all(
        [
          call("conversations.get", { conversationId: conversationId as never }),
          call("messages.list", { conversationId: conversationId as never, beforeSeq: null, limit: 100 }),
        ],
        { concurrency: 2 },
      ),
      ([view, messages]) => Message.LoadedConversation({ view, messages }),
    ),
)

/** An older page of a conversation's main flow, before `beforeSeq`. */
export const LoadOlder = Command.make(
  "LoadOlder",
  { args: { conversationId: Id, beforeSeq: Schema.Number } },
  ({ conversationId, beforeSeq }) =>
    orFailed(call("messages.list", { conversationId: conversationId as never, beforeSeq, limit: 100 }), (messages) =>
      Message.LoadedOlder({ conversationId, messages }),
    ),
)

/** A conversation's newest page before it's opened. Silent: a failure just moves on to the next one. */
export const Preload = Command.make("Preload", { args: { conversationId: Id } }, ({ conversationId }) =>
  Effect.all(
    [
      call("conversations.get", { conversationId: conversationId as never }),
      call("messages.list", { conversationId: conversationId as never, beforeSeq: null, limit: 100 }),
    ],
    { concurrency: 2 },
  ).pipe(
    Effect.match({
      onSuccess: ([view, messages]) => Message.Preloaded({ loaded: { view, messages } }),
      onFailure: () => Message.Preloaded({ loaded: null }),
    }),
  ),
)

/** After each bootstrap: every conversation I'm in is delivered. A miss is harmless: the next bootstrap sends it again. */
export const MarkAllDelivered = Command.make("MarkAllDelivered", {}, () =>
  call("conversations.markAllDelivered", {}).pipe(Effect.ignore, Effect.as(Message.Ignored())),
)

/** My app has these conversations up to `seq`. A miss is harmless: the next bootstrap's markAllDelivered covers it. */
export const MarkDelivered = Command.make(
  "MarkDelivered",
  { args: { marks: Schema.Array(Schema.Struct({ conversationId: Id, seq: Schema.Number })) } },
  ({ marks }) =>
    call("conversations.markDelivered", { marks: marks as never }).pipe(Effect.ignore, Effect.as(Message.Ignored())),
)

/** Collects live delivered marks for about a second, so a burst of messages makes one call. */
export const WaitAcks = Command.make("WaitAcks", {}, () =>
  Effect.sleep("1 second").pipe(Effect.as(Message.ElapsedAcks())),
)

export const LoadReadBy = Command.make("LoadReadBy", { args: { messageId: Id } }, ({ messageId }) =>
  orFailed(call("messages.receipts", { messageId: messageId as never }), (receipts) =>
    Message.LoadedReadBy({ messageId, receipts }),
  ),
)

/** Brings the "N new messages" divider to the top of the list once it's drawn. */
export const ScrollToUnread = Command.make("ScrollToUnread", {}, () =>
  Effect.promise(() => new Promise((r) => requestAnimationFrame(r))).pipe(
    Effect.map(() => {
      document.getElementById("unread-divider")?.scrollIntoView({ block: "start" })
      return Message.Ignored()
    }),
  ),
)

export const OpenThread = Command.make("OpenThread", { args: { rootId: Id } }, ({ rootId }) =>
  orFailed(call("threads.list", { rootMessageId: rootId as never, beforeSeq: null, limit: 100 }), (t) =>
    Message.LoadedThread(t),
  ),
)

export const RenameThread = Command.make(
  "RenameThread",
  { args: { rootId: Id, title: Schema.NullOr(Schema.String) } },
  ({ rootId, title }) =>
    orFailed(call("threads.rename", { rootMessageId: rootId as never, title }), (message) =>
      Message.Upserted({ message }),
    ),
)

export const LoadThreads = Command.make(
  "LoadThreads",
  { args: { conversationId: Id, closed: Schema.Boolean, subscribed: Schema.Boolean, limit: Schema.Number } },
  ({ conversationId, closed, subscribed, limit }) =>
    orFailed(
      call("threads.inConversation", {
        conversationId: conversationId as never,
        closed,
        subscribed,
        before: null,
        limit,
      }),
      (page) => Message.LoadedThreads({ conversationId, page }),
    ),
)

export const SetThreadClosed = Command.make(
  "SetThreadClosed",
  { args: { rootId: Id, closed: Schema.Boolean } },
  ({ rootId, closed }) =>
    orFailed(call(closed ? "threads.close" : "threads.reopen", { rootMessageId: rootId as never }), (message) =>
      Message.Upserted({ message }),
    ),
)

export const DeleteThread = Command.make("DeleteThread", { args: { rootId: Id } }, ({ rootId }) =>
  orFailed(call("threads.delete", { rootMessageId: rootId as never }), () => Message.DeletedThread({ rootId })),
)

export const FollowThread = Command.make(
  "FollowThread",
  { args: { rootId: Id, on: Schema.Boolean } },
  ({ rootId, on }) =>
    orFailed(call("threads.subscribe", { rootMessageId: rootId as never, on }), () =>
      Message.FollowedThread({ rootId, on }),
    ),
)

/** Fire and forget: a failed mark only leaves the thread bold. */
export const MarkThreadRead = Command.make("MarkThreadRead", { args: { rootId: Id } }, ({ rootId }) =>
  call("threads.markRead", { rootMessageId: rootId as never }).pipe(Effect.ignore, Effect.as(Message.Interacted())),
)

export const Send = Command.make(
  "Send",
  {
    args: {
      clientId: Id,
      conversationId: Id,
      body: Schema.String,
      threadRootId: Schema.NullOr(Id),
      alsoSentToRoom: Schema.Boolean,
      replyToId: Schema.NullOr(Id),
    },
  },
  (args) =>
    call("messages.send", {
      clientId: args.clientId,
      conversationId: args.conversationId as never,
      body: args.body,
      threadRootId: args.threadRootId as never,
      alsoSentToRoom: args.alsoSentToRoom,
      replyToId: args.replyToId as never,
    }).pipe(
      Effect.match({
        onSuccess: (message) => Message.Sent({ clientId: args.clientId, message }),
        onFailure: (e) => Message.FailedSend({ clientId: args.clientId, reason: describeFailure(e) }),
      }),
    ),
)

export const Edit = Command.make("Edit", { args: { messageId: Id, body: Schema.String } }, ({ messageId, body }) =>
  call("messages.edit", { messageId: messageId as never, body }).pipe(
    Effect.match({
      onSuccess: (message) => Message.Upserted({ message }),
      onFailure: (e) => Message.FailedEdit({ messageId, body, reason: describeFailure(e) }),
    }),
  ),
)

export const Delete = Command.make("Delete", { args: { messageId: Id } }, ({ messageId }) =>
  orFailed(call("messages.delete", { messageId: messageId as never }), () => Message.Ignored()),
)

/** Select messages' Delete: one by one, stopping at the first failure. */
export const DeleteMessages = Command.make("DeleteMessages", { args: { ids: Schema.Array(Id) } }, ({ ids }) =>
  orFailed(
    Effect.forEach(ids, (id) => call("messages.delete", { messageId: id as never }), { discard: true }),
    () => Message.DeletedMessages(),
  ),
)

/** Copies `messageIds` into another Chat or Room, then opens it. */
export const Forward = Command.make(
  "Forward",
  { args: { messageIds: Schema.Array(Id), toConversationId: Id, hideSender: Schema.Boolean, clientId: Id } },
  (a) =>
    orFailed(
      call("messages.forward", {
        messageIds: a.messageIds as never,
        toConversationId: a.toConversationId as never,
        hideSender: a.hideSender,
        clientId: a.clientId,
      }),
      () => Message.OpenedConversation({ conversationId: a.toConversationId }),
    ),
)

export const React = Command.make(
  "React",
  { args: { messageId: Id, emoji: Schema.String, on: Schema.Boolean } },
  ({ messageId, emoji, on }) =>
    orFailed(call("messages.react", { messageId: messageId as never, emoji, on }), (message) =>
      Message.Upserted({ message }),
    ),
)

export const MarkRead = Command.make(
  "MarkRead",
  { args: { conversationId: Id, seq: Schema.Number } },
  ({ conversationId, seq }) =>
    call("conversations.markRead", { conversationId: conversationId as never, seq }).pipe(
      Effect.match({ onSuccess: () => Message.Ignored(), onFailure: () => Message.Ignored() }),
    ),
)

export const SendTyping = Command.make(
  "SendTyping",
  { args: { conversationId: Id, threadRootId: Schema.NullOr(Id) } },
  ({ conversationId, threadRootId }) =>
    call("conversations.typing", { conversationId: conversationId as never, threadRootId: threadRootId as never }).pipe(
      Effect.ignore,
      Effect.andThen(Effect.sleep("3 seconds")),
      Effect.as(Message.CooledTyping({ where: threadRootId ?? conversationId })),
    ),
)

export const ExpireTyping = Command.make(
  "ExpireTyping",
  { args: { conversationId: Id, memberId: Id, token: Schema.Number } },
  (args) => Effect.sleep("4 seconds").pipe(Effect.as(Message.ExpiredTyping(args))),
)

export const OpenChat = Command.make("OpenChat", { args: { personId: Id } }, ({ personId }) =>
  orFailed(call("chats.open", { personId: personId as never }), (c) =>
    Message.OpenedConversation({ conversationId: c.id }),
  ),
)

export const OpenBotChat = Command.make("OpenBotChat", { args: { botId: Id } }, ({ botId }) =>
  orFailed(call("bots.openChat", { botId: botId as never }), (c) =>
    Message.OpenedConversation({ conversationId: c.id }),
  ),
)

export const CreateGroup = Command.make(
  "CreateGroup",
  { args: { name: Schema.String, firstRoomName: Schema.String, memberIds: Schema.Array(Id) } },
  ({ name, firstRoomName, memberIds }) =>
    orFailed(
      call("groups.create", { name, firstRoomName, memberIds: memberIds as never }),
      (r) => Message.OpenedGroup({ groupId: r.group.id, skipped: r.skipped.length }),
      Busy.createGroup,
    ),
)

/** Settings answers stay in the popup, so a failure (say, no photo bucket) shows there. */
const orSettingsFailed = <A>(effect: Effect.Effect<A, Parameters<typeof describeFailure>[0]>, f: (a: A) => Message) =>
  effect.pipe(
    Effect.match({ onSuccess: f, onFailure: (e) => Message.FailedGroupSettings({ reason: describeFailure(e) }) }),
  )

export const UpdateGroup = Command.make(
  "UpdateGroup",
  { args: { groupId: Id, name: Schema.String } },
  ({ groupId, name }) =>
    orSettingsFailed(call("groups.update", { groupId: groupId as never, name }), (group) =>
      Message.SavedGroup({ group }),
    ),
)

export const CreateSection = Command.make(
  "CreateSection",
  { args: { groupId: Id, name: Schema.String } },
  ({ groupId, name }) =>
    orSettingsFailed(call("groups.createSection", { groupId: groupId as never, name }), (section) =>
      Message.SavedSection({ section }),
    ),
)

export const UpdateRoom = Command.make(
  "UpdateRoom",
  { args: { roomId: Id, name: Schema.String, topic: Schema.NullOr(Schema.String) } },
  ({ roomId, name, topic }) =>
    orSettingsFailed(call("groups.updateRoom", { roomId: roomId as never, name, topic }), (room) =>
      Message.SavedRoom({ room }),
    ),
)

export const MoveRoom = Command.make(
  "MoveRoom",
  { args: { roomId: Id, sectionId: Schema.NullOr(Id), position: Schema.Number } },
  ({ roomId, sectionId, position }) =>
    orSettingsFailed(
      call("groups.moveRoom", { roomId: roomId as never, sectionId: sectionId as never, position }),
      (room) => Message.SavedRoom({ room }),
    ),
)

const PHOTO_SIZE = 512

/** Crops the middle square, scales it to 512 px and encodes JPEG, lowering quality until it fits MAX_PHOTO_BYTES. */
const squarePhoto = (file: File) =>
  Effect.tryPromise({
    try: async () => {
      const bitmap = await createImageBitmap(file)
      const side = Math.min(bitmap.width, bitmap.height)
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = PHOTO_SIZE
      const ctx = canvas.getContext("2d")!
      // JPEG has no alpha: a transparent PNG would turn black.
      ctx.fillStyle = "#fff"
      ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE)
      ctx.drawImage(
        bitmap,
        (bitmap.width - side) / 2,
        (bitmap.height - side) / 2,
        side,
        side,
        0,
        0,
        PHOTO_SIZE,
        PHOTO_SIZE,
      )
      bitmap.close()
      for (const quality of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4]) {
        const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", quality))
        if (blob && blob.size <= MAX_PHOTO_BYTES) return bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
      }
      throw new Error("too big")
    },
    catch: () => new Invalid({ message: t("badImage") }),
  })

const bytesToBase64 = (bytes: Uint8Array) => {
  let s = ""
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const photoOf = (file: File | null) =>
  file ? Effect.map(squarePhoto(file), (data) => ({ contentType: "image/jpeg" as const, data })) : Effect.succeed(null)

/** `file: null` removes the photo. */
export const SetGroupPhoto = Command.make(
  "SetGroupPhoto",
  { args: { groupId: Id, file: Schema.NullOr(Schema.instanceOf(File)) }, mode: "switch" },
  ({ groupId, file }) =>
    orSettingsFailed(
      Effect.flatMap(photoOf(file), (photo) => call("groups.setPhoto", { groupId: groupId as never, photo })),
      (group) => Message.SavedGroup({ group }),
    ),
)

/** My photo (`botId: null`) or my Bot's; `file: null` removes it. */
export const SetAccountPhoto = Command.make(
  "SetAccountPhoto",
  { args: { botId: Schema.NullOr(Id), file: Schema.NullOr(Schema.instanceOf(File)) }, mode: "switch" },
  ({ botId, file }) =>
    Effect.flatMap(photoOf(file), (photo): Effect.Effect<Message, Parameters<typeof describeFailure>[0]> =>
      botId === null
        ? Effect.map(call("me.setPhoto", { photo }), (person) => Message.SavedMyPhoto({ person }))
        : Effect.map(call("bots.setPhoto", { botId: botId as never, photo }), (bot) => Message.SavedBotPhoto({ bot })),
    ).pipe(
      Effect.match({
        onSuccess: (m) => m,
        onFailure: (e) => Message.FailedAccountPhoto({ botId, reason: describeFailure(e) }),
      }),
    ),
)

/** A Group (`group: true`), person or Bot photo as an object URL; "" when it can't load, so the initials show instead. */
export const LoadPhoto = Command.make(
  "LoadPhoto",
  { args: { id: Id, group: Schema.Boolean, key: Schema.String } },
  ({ id, group, key }) =>
    (group ? call("groups.photo", { groupId: id as never }) : call("accounts.photo", { memberId: id as never })).pipe(
      Effect.map((p) => {
        const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0))
        return URL.createObjectURL(new Blob([bytes], { type: p.contentType }))
      }),
      Effect.orElseSucceed(() => ""),
      Effect.map((url) => Message.LoadedPhoto({ key, url })),
    ),
)

export const CreateRoom = Command.make(
  "CreateRoom",
  { args: { groupId: Id, name: Schema.String, sectionId: Schema.NullOr(Id), icon: Schema.NullOr(Schema.String) } },
  ({ groupId, name, sectionId, icon }) =>
    orFailed(
      call("groups.createRoom", { groupId: groupId as never, name, sectionId: sectionId as never, topic: null, icon }),
      (room) => Message.CreatedRoom({ room }),
      Busy.createRoom,
    ),
)

/** Name, topic and icon; then the section, only when it changed (moveRoom keeps the room's place). */
export const SaveRoom = Command.make(
  "SaveRoom",
  {
    args: {
      groupId: Id,
      roomId: Id,
      name: Schema.String,
      topic: Schema.NullOr(Schema.String),
      icon: Schema.NullOr(Schema.String),
      move: Schema.NullOr(Schema.Struct({ sectionId: Schema.NullOr(Id), position: Schema.Number })),
    },
  },
  ({ groupId, roomId, name, topic, icon, move }) =>
    orFailed(
      call("groups.updateRoom", { roomId: roomId as never, name, topic, icon }).pipe(
        Effect.andThen(
          move
            ? call("groups.moveRoom", {
                roomId: roomId as never,
                sectionId: move.sectionId as never,
                position: move.position,
              })
            : Effect.void,
        ),
      ),
      () => Message.SavedGroupLayout({ groupId, busy: Busy.saveRoom }),
      Busy.saveRoom,
    ),
)

/** A new section when `sectionId` is null, else a rename. */
export const SaveSection = Command.make(
  "SaveSection",
  { args: { groupId: Id, sectionId: Schema.NullOr(Id), name: Schema.String } },
  ({ groupId, sectionId, name }) =>
    orFailed(
      sectionId === null
        ? call("groups.createSection", { groupId: groupId as never, name })
        : call("groups.updateSection", { sectionId: sectionId as never, name }),
      () => Message.SavedGroupLayout({ groupId, busy: Busy.saveSection }),
      Busy.saveSection,
    ),
)

export const DeleteSection = Command.make(
  "DeleteSection",
  { args: { groupId: Id, sectionId: Id } },
  ({ groupId, sectionId }) =>
    orFailed(
      call("groups.deleteSection", { sectionId: sectionId as never }),
      () => Message.SavedGroupLayout({ groupId, busy: Busy.saveSection }),
      Busy.saveSection,
    ),
)

export const DeleteRoom = Command.make("DeleteRoom", { args: { groupId: Id, roomId: Id } }, ({ groupId, roomId }) =>
  orFailed(
    call("groups.deleteRoom", { roomId: roomId as never }),
    () => Message.DeletedRoom({ groupId, roomId }),
    Busy.saveRoom,
  ),
)

export const RemoveMember = Command.make(
  "RemoveMember",
  { args: { groupId: Id, memberId: Id } },
  ({ groupId, memberId }) =>
    orFailed(
      call("groups.removeMember", { groupId: groupId as never, memberId: memberId as never }),
      () => Message.RemovedMember(),
      Busy.removeMember,
    ),
)

export const CreateInvite = Command.make("CreateInvite", { args: { groupId: Id } }, ({ groupId }) =>
  orFailed(
    call("groups.createInvite", { groupId: groupId as never, expiresInMs: 7 * 86_400_000, maxUses: null }),
    (invite) => Message.CreatedInvite({ invite }),
  ),
)

export const LoadMembers = Command.make("LoadMembers", { args: { groupId: Id } }, ({ groupId }) =>
  orFailed(call("groups.members", { groupId: groupId as never }), (members) =>
    Message.LoadedMembers({ groupId, members }),
  ),
)

export const AddBotToGroup = Command.make(
  "AddBotToGroup",
  { args: { groupId: Id, botId: Id, name: Schema.String } },
  (a) =>
    orFailed(call("groups.addBot", { groupId: a.groupId as never, botId: a.botId as never }), () =>
      Message.AddedBot({ name: a.name }),
    ),
)

export const Leave = Command.make("Leave", { args: { groupId: Id } }, ({ groupId }) =>
  orFailed(call("groups.leave", { groupId: groupId as never }), () => Message.LeftGroup()),
)

export const PreviewInvite = Command.make("PreviewInvite", { args: { code: Schema.String } }, ({ code }) =>
  call("groups.previewInvite", { code }).pipe(
    Effect.match({
      onSuccess: (preview) => Message.LoadedInvite({ preview }),
      onFailure: (e) => Message.FailedInvite({ reason: describeFailure(e) }),
    }),
  ),
)

export const Join = Command.make("Join", { args: { code: Schema.String } }, ({ code }) =>
  orFailed(call("groups.join", { code }), (group) => Message.OpenedGroup({ groupId: group.id }), Busy.join),
)

// ---- bots and approvals ------------------------------------------------------------

export const Decide = Command.make("Decide", { args: { approvalId: Id, decision: ApprovalDecision } }, (a) =>
  orFailed(
    call("approvals.decide", { approvalId: a.approvalId as never, decision: a.decision }),
    (approval) => Message.Decided({ approval }),
    Busy.decide(a.approvalId),
  ),
)

export const Answer = Command.make("Answer", { args: { approvalId: Id, answers: Answers } }, (a) =>
  orFailed(
    call("approvals.answer", { approvalId: a.approvalId as never, answers: a.answers }),
    (approval) => Message.Decided({ approval }),
    Busy.decide(a.approvalId),
  ),
)

/**
 * Approvals that approval messages point at but `approvals.pending` didn't return:
 * decided or expired ones, after a reload. Only the Bot owner may read one, so a
 * refusal just leaves that card neutral.
 */
export const LoadApprovals = Command.make("LoadApprovals", { args: { ids: Schema.Array(Id) } }, ({ ids }) =>
  Effect.forEach(ids, (id) => call("approvals.get", { approvalId: id as never }).pipe(Effect.option), {
    concurrency: 4,
  }).pipe(
    Effect.map((found) =>
      Message.LoadedApprovals({ approvals: found.flatMap((o) => (o._tag === "Some" ? [o.value] : [])) }),
    ),
  ),
)

export const StopBot = Command.make("StopBot", { args: { botId: Id, turnId: Id } }, (a) =>
  orFailed(
    call("bots.stop", { botId: a.botId as never, turnId: a.turnId as never }),
    () => Message.Stopped({ turnId: a.turnId }),
    Busy.stop(a.turnId),
  ),
)

export const ScrollTo = Command.make("ScrollTo", { args: { elementId: Schema.String } }, ({ elementId }) =>
  Effect.sync(() => {
    document.getElementById(elementId)?.scrollIntoView({ block: "center", behavior: "smooth" })
    return Message.Ignored()
  }),
)

/** Scrolls a pane to a loaded message and flashes it; nothing when it isn't loaded. */
export const ShowMessage = Command.make(
  "ShowMessage",
  { args: { messageId: Schema.String, pane: Schema.String } },
  ({ messageId, pane }) =>
    Effect.sync(() => {
      const row = document.querySelector<HTMLElement>(
        `[data-pane=${pane}] [data-message-id="${CSS.escape(messageId)}"]`,
      )
      row?.scrollIntoView({ block: "center", behavior: "smooth" })
      row?.animate([{ backgroundColor: "var(--selected)" }, { backgroundColor: "transparent" }], {
        duration: 1600,
        easing: "ease-out",
      })
      return Message.Ignored()
    }),
)

/** After "New thread": the main composer, ready to type. */
export const FocusComposer = Command.make("FocusComposer", { args: { pane: Schema.String } }, ({ pane }) =>
  Effect.sync(() => {
    document.querySelector<HTMLElement>(`[data-pane=${pane}] form [contenteditable]`)?.focus()
    return Message.Ignored()
  }),
)

/** Up in an empty composer (Telegram desktop): the message's edit field, ready to type, with the caret at its end. */
export const FocusEdit = Command.make("FocusEdit", { args: { messageId: Schema.String } }, ({ messageId }) =>
  Effect.promise(() => new Promise((r) => requestAnimationFrame(r))).pipe(
    Effect.map(() => {
      const field = document.querySelector<HTMLTextAreaElement>(`[data-message-id="${CSS.escape(messageId)}"] textarea`)
      field?.focus()
      field?.setSelectionRange(field.value.length, field.value.length)
      field?.closest("li")?.scrollIntoView({ block: "nearest" })
      return Message.Ignored()
    }),
  ),
)

/** Selects the thread name field once it's drawn. */
export const FocusThreadName = Command.make("FocusThreadName", {}, () =>
  Effect.promise(() => new Promise((r) => requestAnimationFrame(r))).pipe(
    Effect.map(() => {
      document.querySelector<HTMLInputElement>("[data-pane=thread] header input")?.select()
      return Message.Ignored()
    }),
  ),
)

// ---- me ------------------------------------------------------------------------

export const SetStatus = Command.make(
  "SetStatus",
  {
    args: {
      emoji: Schema.String,
      text: Schema.String,
      clearAfter: ClearAfter,
      dnd: Schema.Boolean,
      clear: Schema.Boolean,
    },
  },
  (a) =>
    Effect.gen(function* () {
      const custom = customStatus(a, yield* Clock.currentTimeMillis)
      return yield* orFailed(call("me.setStatus", { custom, dnd: a.dnd }), (status) => Message.SavedStatus({ status }))
    }),
)

/** Light/dark/system and the chat theme, on screen and saved for this device. */
export const ApplyTheme = Command.make("ApplyTheme", { args: { mode: Theme, theme: NawahTheme } }, ({ mode, theme }) =>
  Effect.sync(() => {
    applyTheme(mode, theme)
    writePref("theme", mode)
    writePref("chatTheme", encodeTheme(theme))
    return Message.Ignored()
  }),
)

/** A picked photo, checked, downscaled and encoded for this device's wallpaper. */
export const LoadWallpaperImage = Command.make(
  "LoadWallpaperImage",
  { args: { file: Schema.instanceOf(File) }, mode: "switch" },
  ({ file }) => {
    const problem = fileProblem(file)
    return problem
      ? Effect.succeed(
          Message.FailedWallpaperImage({ reason: t(problem === "notImage" ? "wallpaperNotImage" : "wallpaperTooBig") }),
        )
      : Effect.tryPromise(() => downscale(file)).pipe(
          Effect.match({
            onSuccess: (image) => Message.LoadedWallpaperImage({ image }),
            onFailure: () => Message.FailedWallpaperImage({ reason: t("wallpaperTooBig") }),
          }),
        )
  },
)

/** Shows and keeps (or removes) the wallpaper photo of this device. */
export const SaveWallpaperImage = Command.make(
  "SaveWallpaperImage",
  { args: { image: Schema.NullOr(Schema.String) } },
  ({ image }) =>
    Effect.sync(() =>
      applyWallpaperImage(image) ? Message.Ignored() : Message.FailedWallpaperImage({ reason: t("wallpaperNoRoom") }),
    ),
)

/** Profile answers show on the Profile page, so a refusal shows there. */
export const UpdateProfile = Command.make(
  "UpdateProfile",
  { args: { displayName: Schema.String, handle: Schema.optionalKey(Schema.String) } },
  (a) =>
    call("me.update", a).pipe(
      Effect.match({
        onSuccess: (person) => Message.SavedProfile({ person }),
        // A taken handle shows under the handle field.
        onFailure: (e) =>
          e._tag === "Conflict"
            ? Message.FailedProfileHandle({ reason: t("mySettings.handleTaken") })
            : Message.FailedProfile({ reason: describeFailure(e) }),
      }),
    ),
)

export const ChangePassword = Command.make(
  "ChangePassword",
  { args: { current: Schema.String, next: Schema.String } },
  (a) =>
    call("me.changePassword", a).pipe(
      Effect.match({
        onSuccess: () => Message.ChangedPassword(),
        onFailure: (e) => Message.FailedPassword({ reason: describeFailure(e) }),
      }),
    ),
)

const sessions = call("me.sessions", {})

export const LoadSessions = Command.make("LoadSessions", {}, () =>
  orFailed(sessions, (sessions) => Message.LoadedSessions({ sessions })),
)

export const RevokeSession = Command.make("RevokeSession", { args: { sessionId: Id } }, ({ sessionId }) =>
  orFailed(call("me.revokeSession", { sessionId: sessionId as never }).pipe(Effect.andThen(sessions)), (sessions) =>
    Message.LoadedSessions({ sessions }),
  ),
)

export const RevokeOtherSessions = Command.make("RevokeOtherSessions", {}, () =>
  orFailed(call("me.revokeOtherSessions", {}).pipe(Effect.andThen(sessions)), (sessions) =>
    Message.LoadedSessions({ sessions }),
  ),
)

// ---- contacts, privacy and blocking ----------------------------------------------

export const LoadContacts = Command.make("LoadContacts", {}, () =>
  orFailed(call("contacts.list", { offset: 0, limit: 100 }), (people) => Message.LoadedContacts({ people })),
)

export const SaveContact = Command.make(
  "SaveContact",
  { args: { personId: Id, name: Schema.NullOr(Schema.String), adding: Schema.Boolean } },
  ({ personId, name, adding }) =>
    orFailed(
      adding
        ? call("contacts.add", { personId: personId as never, name })
        : call("contacts.rename", { personId: personId as never, name }),
      (person) => Message.SavedContact({ people: [person], added: adding }),
    ),
)

/** Several people from the picker, one after the other. */
export const AddContacts = Command.make("AddContacts", { args: { personIds: Schema.Array(Id) } }, ({ personIds }) =>
  orFailed(
    Effect.forEach(personIds, (personId) => call("contacts.add", { personId: personId as never })),
    (people) => Message.SavedContact({ people, added: true }),
  ),
)

export const RemoveContact = Command.make(
  "RemoveContact",
  { args: { personId: Id, name: Schema.String } },
  ({ personId, name }) =>
    orFailed(call("contacts.remove", { personId: personId as never }), () =>
      Message.RemovedContact({ personId, name }),
    ),
)

const blocked = call("blocks.list", { offset: 0, limit: 100 })

export const LoadBlocked = Command.make("LoadBlocked", {}, () =>
  orFailed(blocked, (people) => Message.LoadedBlocked({ people })),
)

/** `name`: one person, for the "… is blocked" toast; null for several from the picker. */
export const Block = Command.make(
  "Block",
  { args: { personIds: Schema.Array(Id), name: Schema.NullOr(Schema.String) } },
  ({ personIds, name }) =>
    orFailed(
      Effect.forEach(personIds, (personId) => call("blocks.add", { personId: personId as never })).pipe(
        Effect.andThen(blocked),
      ),
      (people) => Message.Blocked({ people, name }),
    ),
)

export const Unblock = Command.make("Unblock", { args: { personId: Id, name: Schema.String } }, ({ personId, name }) =>
  orFailed(call("blocks.remove", { personId: personId as never }), () => Message.Unblocked({ personId, name })),
)

export const SetPrivacy = Command.make(
  "SetPrivacy",
  { args: { key: PrivacyKey, rule: PrivacyRule } },
  ({ key, rule }) => orFailed(call("privacy.set", { key, rule }), (settings) => Message.SavedPrivacy({ settings })),
)

export const SetReadReceipts = Command.make("SetReadReceipts", { args: { on: Schema.Boolean } }, ({ on }) =>
  orFailed(call("privacy.setReadReceipts", { on }), (settings) => Message.SavedPrivacy({ settings })),
)

export const LoadPrivacy = Command.make("LoadPrivacy", {}, () =>
  orFailed(call("privacy.get", {}), (settings) => Message.SavedPrivacy({ settings })),
)

/** The picker's search beyond the people I know: after a short pause, so typing doesn't send a call per key. */
export const SearchPickerPeople = Command.make("SearchPickerPeople", { args: { query: Schema.String } }, ({ query }) =>
  Effect.sleep("250 millis").pipe(
    Effect.andThen(call("people.search", { query, limit: 20 })),
    Effect.match({
      onSuccess: (people) => Message.FoundPickerPeople({ query, people }),
      onFailure: () => Message.Ignored(),
    }),
  ),
)

/** The locale is read once at startup, so a new choice is saved and the page reloads. */
export const ApplyLocale = Command.make("ApplyLocale", { args: { locale: LocalePref } }, ({ locale }) =>
  Effect.sync(() => {
    writePref("locale", locale)
    location.reload()
    return Message.Ignored()
  }),
)

export const SaveThreadWidth = Command.make("SaveThreadWidth", { args: { width: Schema.Number } }, ({ width }) =>
  Effect.sync(() => {
    writePref("threadWidth", String(width))
    return Message.Ignored()
  }),
)

export const SaveRecentEmoji = Command.make(
  "SaveRecentEmoji",
  { args: { recent: Schema.Array(Schema.String) } },
  ({ recent }) =>
    Effect.sync(() => {
      writePref("emoji.recent", JSON.stringify(recent))
      return Message.Ignored()
    }),
)

export const SaveListWidth = Command.make("SaveListWidth", { args: { width: Schema.Number } }, ({ width }) =>
  Effect.sync(() => {
    writePref("listWidth", String(width))
    return Message.Ignored()
  }),
)

export const SaveListPinned = Command.make("SaveListPinned", { args: { pinned: Schema.Boolean } }, ({ pinned }) =>
  Effect.sync(() => {
    writePref("listPinned", pinned ? "1" : "0")
    return Message.Ignored()
  }),
)

export const LoadMePage = Command.make("LoadMePage", {}, () =>
  orFailed(
    Effect.all({ connectors: call("connectors.list", {}), bots: call("bots.list", {}) }, { concurrency: 2 }),
    (r) => Message.LoadedMePage(r),
  ),
)

export const CreateLink = Command.make("CreateLink", {}, () =>
  orFailed(call("connectors.createLink", {}), (link) => Message.CreatedLink({ link })),
)

export const CopyText = Command.make("CopyText", { args: { text: Schema.String } }, ({ text }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
    Effect.match({
      onSuccess: () => Message.Copied(),
      onFailure: () => Message.Failed({ reason: t("copyFailed") }),
    }),
  ),
)

/** Copies `href` as a full link to this page. */
export const CopyLink = Command.make("CopyLink", { args: { href: Schema.String } }, ({ href }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(new URL(href, location.href).href)).pipe(
    Effect.match({
      onSuccess: () => Message.Copied(),
      onFailure: () => Message.Failed({ reason: t("copyFailed") }),
    }),
  ),
)

export const ResetCopied = Command.make("ResetCopied", {}, () =>
  Effect.sleep("3 seconds").pipe(Effect.as(Message.ResetCopied())),
)

/** Waits until a connector link's `expiresAt`. */
export const ExpireLink = Command.make(
  "ExpireLink",
  { args: { code: Schema.String, expiresAt: Schema.Number } },
  ({ code, expiresAt }) =>
    Clock.currentTimeMillis.pipe(
      Effect.flatMap((now) => Effect.sleep(Math.max(0, expiresAt - now))),
      Effect.as(Message.ExpiredLink({ code })),
    ),
)

export const Revoke = Command.make("Revoke", { args: { connectorId: Id } }, ({ connectorId }) =>
  orFailed(call("connectors.revoke", { connectorId: connectorId as never }), () => Message.Revoked()),
)

export const LoadRules = Command.make("LoadRules", { args: { botId: Id } }, ({ botId }) =>
  orFailed(call("approvals.rules", { botId: botId as never }), (rules) => Message.LoadedRules({ botId, rules })),
)

export const RemoveRule = Command.make("RemoveRule", { args: { botId: Id, ruleId: Id } }, ({ botId, ruleId }) =>
  orFailed(
    call("approvals.removeRule", { ruleId: ruleId as never }).pipe(
      Effect.andThen(call("approvals.rules", { botId: botId as never })),
    ),
    (rules) => Message.LoadedRules({ botId, rules }),
  ),
)

export const UpdateBot = Command.make(
  "UpdateBot",
  {
    args: {
      botId: Id,
      displayName: Schema.String,
      replyIn: ReplyIn,
      chatMode: ChatMode,
      guestAccess: GuestAccess,
      runtimeMode: RuntimeMode,
      model: Schema.NullOr(ModelSelection),
    },
  },
  ({ botId, ...rest }) => orFailed(call("bots.update", { botId: botId as never, ...rest }), () => Message.SavedBot()),
)

/** A partial Bot update from the Access or Recipe tab; answers the saved Bot, with an optional toast. */
export const PatchBot = Command.make(
  "PatchBot",
  {
    args: {
      botId: Id,
      displayName: Schema.String,
      replyIn: ReplyIn,
      runtimeMode: RuntimeMode,
      model: Schema.NullOr(ModelSelection),
      useAccess: Schema.optionalKey(UseAccess),
      guestAccess: Schema.optionalKey(GuestAccess),
      chatAccess: Schema.optionalKey(ChatAccess),
      levelCaps: Schema.optionalKey(LevelCaps),
      paused: Schema.optionalKey(Schema.Boolean),
      soul: Schema.optionalKey(Schema.String),
      instructions: Schema.optionalKey(Schema.String),
      runsOn: Schema.optionalKey(RunsOn),
      toast: Schema.optionalKey(Schema.String),
      busy: Schema.optionalKey(Schema.String),
    },
  },
  ({ botId, toast, busy, ...rest }) =>
    orFailed(
      call("bots.update", { botId: botId as never, ...rest }),
      (bot) => Message.PatchedBot({ bot, ...(toast ? { toast } : {}) }),
      busy,
    ),
)

export const LoadGrants = Command.make("LoadGrants", { args: { botId: Id } }, ({ botId }) =>
  orFailed(call("bots.grants", { botId: botId as never }), (grants) => Message.LoadedGrants({ botId, grants })),
)

export const SetGrant = Command.make(
  "SetGrant",
  { args: { botId: Id, subjectKind: GrantSubjectKind, subjectId: Id, level: GrantLevel } },
  (a) => orFailed(call("bots.setGrant", { ...a, botId: a.botId as never }), (grant) => Message.GotGrant({ grant })),
)

export const RemoveGrant = Command.make(
  "RemoveGrant",
  { args: { botId: Id, subjectKind: GrantSubjectKind, subjectId: Id } },
  (a) => orFailed(call("bots.removeGrant", { ...a, botId: a.botId as never }), () => Message.RemovedGrant(a)),
)

export const SearchGrantPeople = Command.make("SearchGrantPeople", { args: { query: Schema.String } }, ({ query }) =>
  Effect.sleep("150 millis").pipe(
    Effect.andThen(
      orFailed(call("people.search", { query, limit: 8 }), (people) => Message.LoadedGrantPeople({ query, people })),
    ),
  ),
)

export const LoadRequests = Command.make("LoadRequests", {}, () =>
  call("bots.requests", {}).pipe(
    Effect.match({
      onSuccess: (requests) => Message.LoadedRequests({ requests }),
      // Not every account owns a Bot, and an old server has no requests: nothing to show.
      onFailure: () => Message.Ignored(),
    }),
  ),
)

export const AnswerRequest = Command.make(
  "AnswerRequest",
  { args: { requestId: Id, answer: RequestAnswer } },
  ({ requestId, answer }) =>
    call("bots.answerRequest", { requestId: requestId as never, answer }).pipe(
      Effect.match({
        onSuccess: (request) => Message.AnsweredRequest({ request }),
        onFailure: (e) =>
          e._tag === "Conflict"
            ? Message.StaleRequest({ requestId })
            : Message.Failed({ reason: describeFailure(e), busy: `answer:${requestId}` }),
      }),
    ),
)

export const LoadActivity = Command.make(
  "LoadActivity",
  { args: { botId: Id, before: Schema.NullOr(Schema.Number) } },
  ({ botId, before }) =>
    orFailed(call("bots.activity", { botId: botId as never, before, limit: ACTIVITY_PAGE }), (page) =>
      Message.LoadedActivity({ botId, page, more: before !== null }),
    ),
)

export const LoadRunner = Command.make("LoadRunner", { args: { botId: Id } }, ({ botId }) =>
  call("bots.myRunner", { botId: botId as never }).pipe(
    Effect.match({
      onSuccess: (runner) => Message.LoadedRunner({ botId, runner }),
      onFailure: () => Message.Ignored(),
    }),
  ),
)

export const SetRunner = Command.make(
  "SetRunner",
  {
    args: {
      botId: Id,
      connectorId: Id,
      projectId: Schema.NullOr(Id),
      model: Schema.NullOr(ModelSelection),
      runtimeMode: RuntimeMode,
      toast: Schema.String,
    },
  },
  ({ toast, ...a }) =>
    orFailed(
      call("bots.setRunner", {
        botId: a.botId as never,
        connectorId: a.connectorId as never,
        projectId: a.projectId as never,
        model: a.model,
        runtimeMode: a.runtimeMode,
      }),
      (runner) => Message.LoadedRunner({ botId: a.botId, runner, toast }),
      "save-runner",
    ),
)

export const RemoveRunner = Command.make("RemoveRunner", { args: { botId: Id } }, ({ botId }) =>
  orFailed(call("bots.removeRunner", { botId: botId as never }), () => Message.LoadedRunner({ botId, runner: null })),
)

export const NewConversation = Command.make("NewConversation", { args: { conversationId: Id } }, ({ conversationId }) =>
  orFailed(call("bots.newConversation", { conversationId: conversationId as never }), () => Message.Ignored()),
)

export const DeleteBot = Command.make("DeleteBot", { args: { botId: Id } }, ({ botId }) =>
  orFailed(call("bots.delete", { botId: botId as never }), () => Message.DeletedBot()),
)

// ---- new -----------------------------------------------------------------------

export const SearchPeople = Command.make("SearchPeople", { args: { query: Schema.String } }, ({ query }) =>
  Effect.sleep("150 millis").pipe(
    Effect.andThen(
      orFailed(call("people.search", { query, limit: 20 }), (people) => Message.LoadedPeople({ query, people })),
    ),
  ),
)

export const LoadProjects = Command.make("LoadProjects", { args: { connectorId: Id } }, ({ connectorId }) =>
  orFailed(call("connectors.projects", { connectorId: connectorId as never }), (projects) =>
    Message.LoadedProjects({ connectorId, projects }),
  ),
)

export const LoadModels = Command.make("LoadModels", { args: { connectorId: Id } }, ({ connectorId }) =>
  orFailed(call("connectors.models", { connectorId: connectorId as never }), (models) =>
    Message.LoadedModels({ connectorId, models }),
  ),
)

export const CreateBot = Command.make(
  "CreateBot",
  {
    args: {
      connectorId: Id,
      projectId: Id,
      handle: Schema.String,
      displayName: Schema.String,
      replyIn: ReplyIn,
      chatMode: ChatMode,
      soul: Schema.String,
      instructions: Schema.String,
      runtimeMode: RuntimeMode,
      model: Schema.NullOr(ModelSelection),
    },
  },
  (a) =>
    orFailed(
      call("bots.create", {
        connectorId: a.connectorId as never,
        t3ProjectId: a.projectId as never,
        handle: a.handle,
        displayName: a.displayName,
        replyIn: a.replyIn,
        chatMode: a.chatMode,
        soul: a.soul,
        instructions: a.instructions,
        runtimeMode: a.runtimeMode,
        model: a.model,
      }).pipe(Effect.flatMap((bot) => call("bots.openChat", { botId: bot.id }))),
      (c) => Message.OpenedConversation({ conversationId: c.id }),
      Busy.createBot,
    ),
)

export const ExpireToast = Command.make("ExpireToast", { args: { id: Schema.Number } }, ({ id }) =>
  Effect.sleep("4 seconds").pipe(Effect.as(Message.ClearedToast({ id }))),
)

/** Focus in the open account menu: the first item (`step` 0), or `step` items from the focused one, wrapping. */
export const FocusMenuItem = Command.make("FocusMenuItem", { args: { step: Schema.Number } }, ({ step }) =>
  Effect.sync(() => {
    const items = [...document.querySelectorAll<HTMLElement>("[data-menu=account] [role^=menuitem]")]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = step === 0 || at < 0 ? 0 : (at + step + items.length) % items.length
    items[next]?.focus()
    return Message.Ignored()
  }),
)

// ---- room frame: members panel and search ------------------------------------------

/** Waits before a sender's hover card shows (or hides), so passing the pointer over a name does nothing. */
export const SenderHoverDelay = Command.make(
  "SenderHoverDelay",
  { args: { token: Schema.Number, memberId: Schema.String, x: Schema.Number, y: Schema.Number, ms: Schema.Number } },
  ({ ms, ...args }) => Effect.sleep(ms).pipe(Effect.as(Message.ElapsedSenderHover(args))),
)

export const SaveMembersOpen = Command.make("SaveMembersOpen", { args: { open: Schema.Boolean } }, ({ open }) =>
  Effect.sync(() => {
    writePref("membersOpen", open ? "1" : "0")
    return Message.Ignored()
  }),
)

let latestGuestSearch = 0

/** Guest Bots I may @mention here for the query being typed; failures just leave the picker to members. */
export const SearchGuests = Command.make(
  "SearchGuests",
  { args: { conversationId: Id, query: Schema.String } },
  ({ conversationId, query }) => {
    const mine = ++latestGuestSearch
    return Effect.sleep("150 millis").pipe(
      // Debounce: a newer keystroke started meanwhile, so this one never calls.
      Effect.andThen(() =>
        latestGuestSearch !== mine
          ? Effect.succeed(Message.Ignored())
          : call("bots.guests", { conversationId: conversationId as never, query, limit: 5 }).pipe(
              Effect.match({
                onSuccess: (bots) => Message.LoadedGuests({ conversationId, query, bots }),
                onFailure: () => Message.Ignored(),
              }),
            ),
      ),
    )
  },
)

export const SearchMessages = Command.make(
  "SearchMessages",
  { args: { conversationId: Id, query: Schema.String } },
  ({ conversationId, query }) =>
    Effect.sleep("200 millis").pipe(
      Effect.andThen(
        orFailed(call("messages.search", { conversationId: conversationId as never, query, limit: 20 }), (results) =>
          Message.LoadedSearch({ conversationId, query, results }),
        ),
      ),
    ),
)

/** Older main-flow pages until `seq` is loaded (at most 10 pages, 1,000 messages). */
export const LoadUntil = Command.make(
  "LoadUntil",
  { args: { conversationId: Id, seq: Schema.Number, beforeSeq: Schema.Number } },
  ({ conversationId, seq, beforeSeq }) =>
    orFailed(
      Effect.gen(function* () {
        const pages: Array<ChatMessage> = []
        let before = beforeSeq
        for (let i = 0; i < 10 && before > seq; i++) {
          const page = yield* call("messages.list", {
            conversationId: conversationId as never,
            beforeSeq: before,
            limit: 100,
          })
          if (page.length === 0) break
          pages.unshift(...page)
          before = page[0]!.seq
        }
        return pages
      }),
      (messages) => Message.LoadedOlder({ conversationId, messages }),
    ),
)

/** Waits up to 3 s for a message's row to render, then scrolls to it and flashes it. */
export const RevealMessage = Command.make(
  "RevealMessage",
  { args: { messageId: Schema.String, pane: Schema.String } },
  ({ messageId, pane }) =>
    Effect.gen(function* () {
      const find = () =>
        document.querySelector<HTMLElement>(`[data-pane=${pane}] [data-message-id="${CSS.escape(messageId)}"]`)
      for (let i = 0; i < 30 && !find(); i++) yield* Effect.sleep("100 millis")
      const row = find()
      row?.scrollIntoView({ block: "center", behavior: "smooth" })
      row?.animate([{ backgroundColor: "var(--selected)" }, { backgroundColor: "transparent" }], {
        duration: 1600,
        easing: "ease-out",
      })
      return Message.Ignored()
    }),
)

// ---- roles, bans, overwrites (SPEC permissions §A) --------------------------------

export const LoadRoles = Command.make("LoadRoles", { args: { groupId: Id } }, ({ groupId }) =>
  orFailed(call("roles.list", { groupId: groupId as never }), (roles) => Message.LoadedRoles({ groupId, roles })),
)

export const CreateRole = Command.make("CreateRole", { args: { groupId: Id, name: Schema.String } }, (a) =>
  orFailed(
    call("roles.create", {
      groupId: a.groupId as never,
      name: a.name,
      color: null,
      permissions: [],
      mentionable: false,
      hoist: false,
    }),
    (role) => Message.UpsertedRole({ role, open: true }),
  ),
)

/** Fields left out stay; a failure reloads the roles so an optimistic change goes back. */
export const UpdateRole = Command.make(
  "UpdateRole",
  {
    args: {
      groupId: Id,
      roleId: Id,
      name: Schema.optionalKey(Schema.String),
      color: Schema.optionalKey(Schema.NullOr(Schema.String)),
      permissions: Schema.optionalKey(Schema.Array(Schema.String)),
      mentionable: Schema.optionalKey(Schema.Boolean),
      hoist: Schema.optionalKey(Schema.Boolean),
    },
  },
  ({ groupId, roleId, ...patch }) =>
    call("roles.update", { roleId: roleId as never, ...patch }).pipe(
      Effect.map((role) => Message.UpsertedRole({ role, open: false })),
      Effect.catch((e) =>
        call("roles.list", { groupId: groupId as never }).pipe(
          Effect.match({
            onSuccess: () => Message.Failed({ reason: describeFailure(e) }),
            onFailure: () => Message.Failed({ reason: describeFailure(e) }),
          }),
        ),
      ),
    ),
)

export const MoveRole = Command.make("MoveRole", { args: { groupId: Id, roleId: Id, position: Schema.Number } }, (a) =>
  orFailed(call("roles.move", { roleId: a.roleId as never, position: a.position }), (roles) =>
    Message.LoadedRoles({ groupId: a.groupId, roles }),
  ),
)

export const DeleteRole = Command.make("DeleteRole", { args: { groupId: Id, roleId: Id } }, (a) =>
  orFailed(call("roles.delete", { roleId: a.roleId as never }), () => Message.DeletedRole(a)),
)

export const GiveRole = Command.make(
  "GiveRole",
  { args: { groupId: Id, memberId: Id, roleId: Id, on: Schema.Boolean } },
  (a) =>
    orFailed(
      call(a.on ? "roles.assign" : "roles.unassign", {
        groupId: a.groupId as never,
        memberId: a.memberId as never,
        roleId: a.roleId as never,
      }),
      (member) => Message.UpdatedMember({ member }),
    ),
)

export const BANS_PAGE = 50

export const LoadBans = Command.make("LoadBans", { args: { groupId: Id, before: Schema.NullOr(Schema.Number) } }, (a) =>
  orFailed(call("groups.bans", { groupId: a.groupId as never, before: a.before, limit: BANS_PAGE }), (bans) =>
    Message.LoadedBans({ groupId: a.groupId, bans, more: a.before !== null, full: bans.length === BANS_PAGE }),
  ),
)

export const Ban = Command.make("Ban", { args: { groupId: Id, memberId: Id } }, (a) =>
  orFailed(call("groups.ban", { groupId: a.groupId as never, memberId: a.memberId as never, reason: null }), () =>
    Message.Banned({ groupId: a.groupId }),
  ),
)

export const Unban = Command.make("Unban", { args: { groupId: Id, memberId: Id } }, (a) =>
  orFailed(call("groups.unban", { groupId: a.groupId as never, memberId: a.memberId as never }), () =>
    Message.Unbanned(a),
  ),
)

export const TransferOwnership = Command.make("TransferOwnership", { args: { groupId: Id, personId: Id } }, (a) =>
  orFailed(call("groups.transferOwnership", { groupId: a.groupId as never, personId: a.personId as never }), () =>
    Message.Transferred({ groupId: a.groupId }),
  ),
)

const Scope = Schema.Struct({ kind: Schema.Literals(["section", "room"]), id: Id })

export const LoadOverwrites = Command.make("LoadOverwrites", { args: { scope: Scope } }, ({ scope }) =>
  orFailed(call("overwrites.get", { scope }), (list) => Message.LoadedOverwrites({ ...scope, list })),
)

export const SetOverwrite = Command.make(
  "SetOverwrite",
  {
    args: {
      scope: Scope,
      target: Schema.Struct({ kind: Schema.Literals(["role", "member"]), id: Id }),
      allow: Schema.Array(Schema.String),
      deny: Schema.Array(Schema.String),
    },
  },
  (a) =>
    call("overwrites.set", a).pipe(
      Effect.map((list) => Message.LoadedOverwrites({ ...a.scope, list })),
      // The answer of a failed set is the list as the server has it, so the control goes back.
      Effect.catch((e) =>
        call("overwrites.get", { scope: a.scope }).pipe(
          Effect.match({
            onSuccess: () => Message.Failed({ reason: describeFailure(e) }),
            onFailure: () => Message.Failed({ reason: describeFailure(e) }),
          }),
        ),
      ),
    ),
)

/** The Invites tab's link: a week, no use limit (like Add people). */
export const CreateTabInvite = Command.make("CreateTabInvite", { args: { groupId: Id } }, ({ groupId }) =>
  orFailed(
    call("groups.createInvite", { groupId: groupId as never, expiresInMs: 7 * 86_400_000, maxUses: null }),
    (invite) => Message.GotTabInvite({ groupId, code: invite.code }),
  ),
)

/** Add room with "Private" on: only the picked roles and members see it. */
export const CreatePrivateRoom = Command.make(
  "CreatePrivateRoom",
  {
    args: {
      groupId: Id,
      name: Schema.String,
      sectionId: Schema.NullOr(Id),
      icon: Schema.NullOr(Schema.String),
      roleIds: Schema.Array(Id),
      memberIds: Schema.Array(Id),
    },
  },
  (a) =>
    orFailed(
      call("groups.createRoom", {
        groupId: a.groupId as never,
        name: a.name,
        sectionId: a.sectionId as never,
        topic: null,
        icon: a.icon,
        private: { roleIds: a.roleIds as never, memberIds: a.memberIds as never },
      }),
      (room) => Message.CreatedRoom({ room }),
      Busy.createRoom,
    ),
)

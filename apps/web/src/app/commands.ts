// Every side effect of the app. Each Command reads the NawahClient Reference,
// calls one or a few RPCs and answers with a Message. Failures become `Failed`.
import { ApprovalDecision, ReplyIn } from "@nawah/contracts"
import { Cause, Clock, Effect, Schema } from "effect"
import { Command } from "effect/ui"
import {
  type ApiPayload,
  type ApiTag,
  type ClientFailure,
  describeFailure,
  NawahClient,
  Offline,
} from "../client/NawahClient.ts"
import { writePref } from "../client/session.ts"
import { Message } from "./messages.ts"
import { Busy, ClearAfter, Theme } from "./model.ts"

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
        Effect.andThen(Effect.fail(new Offline({ message: "Something went wrong" }))),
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
    return Message.Restored({ person: yield* client.restore })
  }),
)

export const SignIn = Command.make("SignIn", { args: { email: Schema.String, password: Schema.String } }, (args) =>
  Effect.gen(function* () {
    const client = yield* NawahClient
    return yield* client.signIn(args)
  }).pipe(
    Effect.match({
      onSuccess: (person) => Message.SignedIn({ person }),
      onFailure: (e) => Message.FailedAuth({ reason: e.message }),
    }),
  ),
)

export const SignUp = Command.make(
  "SignUp",
  { args: { email: Schema.String, password: Schema.String, handle: Schema.String, displayName: Schema.String } },
  (args) =>
    Effect.gen(function* () {
      const client = yield* NawahClient
      return yield* client.signUp(args)
    }).pipe(
      Effect.match({
        onSuccess: (person) => Message.SignedIn({ person }),
        onFailure: (e) => Message.FailedAuth({ reason: e.message }),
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
export const Bootstrap = Command.make("Bootstrap", {}, () =>
  orFailed(
    Effect.all(
      {
        me: call("me.get", {}),
        home: call("home.list", {}),
        approvals: call("approvals.pending", {}),
        inbox: call("inbox.list", { beforeCreatedAt: null, limit: 50 }),
        bots: call("bots.list", {}),
        connectors: call("connectors.list", {}),
      },
      { concurrency: "unbounded" },
    ),
    (r) => Message.Bootstrapped(r),
  ),
)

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

export const OpenThread = Command.make("OpenThread", { args: { rootId: Id } }, ({ rootId }) =>
  orFailed(call("threads.list", { rootMessageId: rootId as never, beforeSeq: null, limit: 100 }), (t) =>
    Message.LoadedThread(t),
  ),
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
    },
  },
  (args) =>
    call("messages.send", {
      clientId: args.clientId,
      conversationId: args.conversationId as never,
      body: args.body,
      threadRootId: args.threadRootId as never,
      alsoSentToRoom: args.alsoSentToRoom,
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

export const SendTyping = Command.make("SendTyping", { args: { conversationId: Id } }, ({ conversationId }) =>
  call("conversations.typing", { conversationId: conversationId as never }).pipe(
    Effect.ignore,
    Effect.andThen(Effect.sleep("3 seconds")),
    Effect.as(Message.CooledTyping({ conversationId })),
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

export const CreateGroupChat = Command.make(
  "CreateGroupChat",
  { args: { personIds: Schema.Array(Id), title: Schema.NullOr(Schema.String) } },
  ({ personIds, title }) =>
    orFailed(
      call("groupChats.create", { personIds: personIds as never, title }),
      (c) => Message.OpenedConversation({ conversationId: c.id }),
      Busy.createGroupChat,
    ),
)

export const CreateGroup = Command.make("CreateGroup", { args: { name: Schema.String } }, ({ name }) =>
  orFailed(
    call("groups.create", { name, firstRoomName: "general" }),
    (r) => Message.OpenedGroup({ groupId: r.group.id }),
    Busy.createGroup,
  ),
)

export const CreateRoom = Command.make(
  "CreateRoom",
  { args: { groupId: Id, name: Schema.String, sectionId: Schema.NullOr(Id) } },
  ({ groupId, name, sectionId }) =>
    orFailed(
      call("groups.createRoom", { groupId: groupId as never, name, sectionId: sectionId as never, topic: null }),
      (room) => Message.CreatedRoom({ room }),
      Busy.createRoom,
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

/** After "New thread": the main composer, ready to type. */
export const FocusComposer = Command.make("FocusComposer", {}, () =>
  Effect.sync(() => {
    document.querySelector<HTMLTextAreaElement>("[data-pane=main] form textarea")?.focus()
    return Message.Ignored()
  }),
)

// ---- inbox ---------------------------------------------------------------------

export const LoadInbox = Command.make("LoadInbox", {}, () =>
  orFailed(call("inbox.list", { beforeCreatedAt: null, limit: 50 }), (items) => Message.LoadedInbox({ items })),
)

export const MarkInboxRead = Command.make("MarkInboxRead", { args: { ids: Schema.Array(Id) } }, ({ ids }) =>
  orFailed(
    call("inbox.markRead", { ids: ids as never }).pipe(
      Effect.andThen(call("inbox.list", { beforeCreatedAt: null, limit: 50 })),
    ),
    (items) => Message.LoadedInbox({ items }),
  ),
)

// ---- me ------------------------------------------------------------------------

const clearAfterMs: Record<ClearAfter, number | null> = {
  never: null,
  "30m": 30 * 60_000,
  "1h": 3_600_000,
  "4h": 4 * 3_600_000,
  today: null,
}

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
      const now = yield* Clock.currentTimeMillis
      const endOfDay = new Date(now)
      endOfDay.setHours(23, 59, 59, 999)
      const ms = clearAfterMs[a.clearAfter]
      const until = a.clearAfter === "today" ? endOfDay.getTime() : ms === null ? undefined : now + ms
      const custom =
        a.clear || (a.emoji === "" && a.text === "")
          ? null
          : {
              ...(a.emoji ? { emoji: a.emoji } : {}),
              ...(a.text ? { text: a.text } : {}),
              ...(until !== undefined ? { until } : {}),
            }
      return yield* orFailed(call("me.setStatus", { custom, dnd: a.dnd }), (status) => Message.SavedStatus({ status }))
    }),
)

export const ApplyTheme = Command.make("ApplyTheme", { args: { theme: Theme } }, ({ theme }) =>
  Effect.sync(() => {
    document.documentElement.dataset["theme"] = theme
    writePref("theme", theme)
    return Message.Ignored()
  }),
)

export const SaveListWidth = Command.make("SaveListWidth", { args: { width: Schema.Number } }, ({ width }) =>
  Effect.sync(() => {
    writePref("listWidth", String(width))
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
      onFailure: () => Message.Failed({ reason: "Couldn't copy. Select the text instead." }),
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
  { args: { botId: Id, displayName: Schema.String, replyIn: ReplyIn } },
  (a) =>
    orFailed(call("bots.update", { botId: a.botId as never, displayName: a.displayName, replyIn: a.replyIn }), () =>
      Message.SavedBot(),
    ),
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

export const CreateBot = Command.make(
  "CreateBot",
  { args: { connectorId: Id, projectId: Id, handle: Schema.String, displayName: Schema.String, replyIn: ReplyIn } },
  (a) =>
    orFailed(
      call("bots.create", {
        connectorId: a.connectorId as never,
        t3ProjectId: a.projectId as never,
        handle: a.handle,
        displayName: a.displayName,
        replyIn: a.replyIn,
      }).pipe(Effect.flatMap((bot) => call("bots.openChat", { botId: bot.id }))),
      (c) => Message.OpenedConversation({ conversationId: c.id }),
      Busy.createBot,
    ),
)

export const ExpireToast = Command.make("ExpireToast", { args: { id: Schema.Number } }, ({ id }) =>
  Effect.sleep("4 seconds").pipe(Effect.as(Message.ClearedToast({ id }))),
)

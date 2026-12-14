import { NawahRpcs, NotFound, type ConversationId, type PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import type {
  AlreadyProcessingMessage,
  EntityNotAssignedToRunner,
  MailboxFull,
  PersistenceError,
} from "effect/cluster/ClusterError"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { Conversation } from "../conversations/Conversation.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { GroupService } from "../groups/GroupService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { asMember } from "../util.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { Presence } from "../presence/Presence.ts"
import { botHandlers } from "./botHandlers.ts"

/** Cluster delivery failures are our bug, not the caller's: they become defects. */
type ClusterError = MailboxFull | AlreadyProcessingMessage | PersistenceError | EntityNotAssignedToRunner
const CLUSTER_TAGS = new Set([
  "MailboxFull",
  "AlreadyProcessingMessage",
  "PersistenceError",
  "EntityNotAssignedToRunner",
])
const dieCluster = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.catch(self, (e) => (CLUSTER_TAGS.has(e._tag) ? Effect.die(e) : Effect.fail(e as Exclude<E, ClusterError>)))

/** The handlers of one socket: they run as the `CurrentPerson` its ticket named. */
export const handlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const people = yield* PeopleService
  const groups = yield* GroupService
  const conversations = yield* ConversationService
  const messages = yield* MessageService
  const inbox = yield* InboxService
  const events = yield* LiveEvents
  const conversationClient = yield* Conversation.client
  const presenceClient = yield* Presence.client

  // When the socket closes, its presence clients leave right away instead of timing out.
  const heartbeatClients = new Set<string>()
  yield* Effect.addFinalizer(() =>
    Effect.forEach(heartbeatClients, (clientId) => presenceClient(me).Disconnect({ clientId }), { discard: true }).pipe(
      Effect.ignoreCause,
    ),
  )

  const inConversation = (conversationId: ConversationId) => conversationClient(conversationId)

  return NawahRpcs.of({
    ...botHandlers,
    "me.get": () =>
      people
        .withStatus([me])
        .pipe(Effect.flatMap(([p]) => (p ? Effect.succeed(p) : Effect.die(new NotFound({ what: "person", id: me }))))),
    "me.setStatus": ({ custom, dnd }) => presenceClient(me).SetStatus({ custom, dnd }).pipe(dieCluster),
    "me.heartbeat": ({ clientId, idle }) => {
      heartbeatClients.add(clientId)
      return presenceClient(me).Heartbeat({ clientId, idle }).pipe(dieCluster)
    },
    "people.search": ({ query, limit }) => people.search(query, limit),
    "home.list": () => conversations.home(me),

    "groups.create": ({ name, firstRoomName }) => groups.create(me, name, firstRoomName),
    "groups.get": ({ groupId }) => groups.get(me, groupId),
    "groups.members": ({ groupId }) => groups.members(me, groupId),
    "groups.createSection": ({ groupId, name }) => groups.createSection(me, groupId, name),
    "groups.createRoom": ({ groupId, name, sectionId, topic }) =>
      groups.createRoom(me, groupId, name, sectionId, topic),
    "groups.updateRoom": ({ roomId, name, topic }) => groups.updateRoom(me, roomId, name, topic),
    "groups.moveRoom": ({ roomId, sectionId, position }) => groups.moveRoom(me, roomId, sectionId, position),
    "groups.createInvite": ({ groupId, expiresInMs, maxUses }) =>
      groups.createInvite(me, groupId, expiresInMs, maxUses),
    "groups.previewInvite": ({ code }) => groups.previewInvite(code),
    "groups.join": ({ code }) => groups.join(me, code),
    "groups.addBot": ({ groupId, botId }) => groups.addBot(me, groupId, botId),
    "groups.removeMember": ({ groupId, memberId }) => groups.removeMember(me, groupId, memberId),
    "groups.leave": ({ groupId }) => groups.leave(me, groupId),

    "conversations.get": ({ conversationId }) => conversations.get(me, conversationId),
    "chats.open": ({ personId }) => conversations.openChat(me, personId),
    "groupChats.create": ({ personIds, title }) => conversations.createGroupChat(me, personIds, title),
    "conversations.markRead": ({ conversationId, seq }) =>
      inConversation(conversationId).MarkRead({ actor: me, conversationId, seq }).pipe(dieCluster),
    "conversations.typing": ({ conversationId }) =>
      conversations.require(conversationId, me).pipe(
        Effect.andThen(conversations.participantPersons(conversationId)),
        Effect.flatMap((ids) =>
          events.publish(
            ids.filter((p: PersonId) => p !== me),
            { _tag: "Typing", conversationId, memberId: asMember(me) },
          ),
        ),
      ),

    "messages.list": ({ conversationId, beforeSeq, limit }) => messages.list(me, conversationId, beforeSeq, limit),
    "messages.send": ({ conversationId, body, clientId, threadRootId, alsoSentToRoom }) =>
      inConversation(conversationId)
        .Send({ conversationId, authorId: me, body, clientId, threadRootId, alsoSentToRoom })
        .pipe(dieCluster),
    "messages.edit": ({ messageId, body }) =>
      messages
        .conversationOf(messageId)
        .pipe(Effect.flatMap((c) => inConversation(c).Edit({ actor: me, messageId, body }).pipe(dieCluster))),
    "messages.delete": ({ messageId }) =>
      messages
        .conversationOf(messageId)
        .pipe(Effect.flatMap((c) => inConversation(c).Delete({ actor: me, messageId }).pipe(dieCluster))),
    "messages.react": ({ messageId, emoji, on }) =>
      messages
        .conversationOf(messageId)
        .pipe(Effect.flatMap((c) => inConversation(c).React({ actor: me, messageId, emoji, on }).pipe(dieCluster))),
    "threads.list": ({ rootMessageId, beforeSeq, limit }) => messages.thread(me, rootMessageId, beforeSeq, limit),

    "inbox.list": ({ beforeCreatedAt, limit }) => inbox.list(me, beforeCreatedAt, limit),
    "inbox.markRead": ({ ids }) => inbox.markRead(me, ids),

    "events.subscribe": () => events.subscribe(me),
  })
})

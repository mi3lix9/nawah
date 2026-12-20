import type {
  ConnectionDraft,
  ConnectionId,
  ConversationId,
  GroupId,
  MemberId,
  MessageId,
  RoomId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { ConnectionService } from "../connections/ConnectionService.ts"

/** Connections, outside people and Thread owners (specs/bot-platform/SPEC.md §6). */
export const connectionHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const connections = yield* ConnectionService
  return {
    "connections.list": (p: { groupId: GroupId }) => connections.list(me, p.groupId),
    "connections.save": (p: { groupId: GroupId; id: ConnectionId | null; draft: ConnectionDraft }) =>
      connections.save(me, p.groupId, p.id, p.draft),
    "connections.delete": (p: { id: ConnectionId }) => connections.delete(me, p.id),
    "connections.rotateKey": (p: { id: ConnectionId }) => connections.rotateKey(me, p.id),
    "connections.contacts": (p: { roomId: RoomId }) => connections.contacts(me, p.roomId),
    "threads.setOwner": (p: { conversationId: ConversationId; rootMessageId: MessageId; owner: MemberId | null }) =>
      connections.setOwner(me, p.conversationId, p.rootMessageId, p.owner),
  }
})

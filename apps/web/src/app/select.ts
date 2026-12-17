// Derived data for views and update functions. Pure. The platform-free part lives in @nawah/client.
import { orderedRooms } from "@nawah/client"
import type { Model } from "./model.ts"

export {
  botDot,
  botOwnerId,
  botStateWords,
  customOf,
  dayLabel,
  directory,
  lastActiveRoot,
  mentionsBot,
  orderedRooms,
  pendingApprovalsFor,
  presenceOf,
  presenceWords,
  rowTime,
  runningTurn,
  sameDay,
  timeLabel,
  unknownApprovals,
  unreadConversations,
  whoOf,
  type Who,
} from "@nawah/client"

/** The conversation whose messages are on screen, if any. */
export const openConversationId = (model: Model): string | null => {
  const route = model.route
  switch (route._tag) {
    case "Conversation":
      return route.params.conversationId
    case "Room": {
      const view = model.store.groups[route.params.groupId]
      return view?.rooms.find((r) => r.room.id === route.params.roomId)?.room.conversationId ?? null
    }
    case "Group": {
      const view = model.store.groups[route.params.groupId]
      if (!view) return null
      const rooms = orderedRooms(view)
      return rooms.length === 1 || !model.mobile ? (rooms[0]?.room.conversationId ?? null) : null
    }
    default:
      return null
  }
}

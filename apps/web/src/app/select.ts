// Derived data for views and update functions. Pure. The platform-free part lives in @nawah/client.
import { messageText, modelKey, orderedRooms, RUNTIME_MODES } from "@nawah/client"
import type { Store } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import type { Model } from "./model.ts"

export {
  answersOf,
  approvalClosed,
  botDot,
  botOwnerId,
  botStateWords,
  customOf,
  dayLabel,
  deletedGone,
  directory,
  lastActiveRoot,
  mentionsBot,
  modelKey,
  noAutoProvider,
  projectDefaultMayLackAuto,
  orderedRooms,
  pendingApprovalsFor,
  pickAnswer,
  presenceOf,
  presenceWords,
  QUESTION_BODY,
  rowTime,
  RUNTIME_MODES,
  runningTurn,
  sameDay,
  timeLabel,
  todoProgress,
  typeAnswer,
  unknownApprovals,
  unknownBotAuthor,
  unreadConversations,
  whoOf,
  type MentionCandidate,
  type Who,
} from "@nawah/client"

/** The open Group shows its rooms column once it has 2+ rooms. */
export const roomsShown = (model: Model) => {
  const route = model.route
  const group = route._tag === "Group" || route._tag === "Room" ? model.store.groups[route.params.groupId] : undefined
  return group !== undefined && orderedRooms(group).length > 1 ? group : undefined
}

/** The rooms (or Bot threads, Settings) column beside the chat list (desktop). */
export const COLUMN_WIDTH = 280

/** Whether the chat list shows: always on a phone (its own screen); on a wide screen unless closed (⌘B). */
export const listOpen = (model: Model) => model.mobile || model.ui.listPinned

/** The width the chat list takes in the layout: all of it, or none when closed. */
export const listShownWidth = (model: Model) => (listOpen(model) ? model.ui.listWidth : 0)

/** The rooms column beside the chat list, when a multi-room Group is open. */
export const roomsWidth = (model: Model) => (roomsShown(model) ? COLUMN_WIDTH : 0)

/** The thread panel's width: at least 320 px, at most what leaves the main pane 360 px beside the list and rooms. */
export const fitThreadWidth = (model: Model, width: number) => {
  const cap = model.windowWidth - listShownWidth(model) - roomsWidth(model) - 360
  return Math.round(Math.max(320, Math.min(width, cap)))
}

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

/** The open thread's root message, once loaded. */
export const rootOf = (model: Model): ChatMessage | undefined => {
  const id = model.ui.threadRootId
  return id === null
    ? undefined
    : Object.values(model.store.messages)
        .flat()
        .find((m) => m.id === id)
}

/** A thread's name: its title, else the root's first line. */
export const threadName = (root: ChatMessage) => root.threadTitle ?? messageText(root).trim().split("\n")[0]!.trim()

/** A Bot form's mode or model control, as the field it sets. Unknown values fall back to Auto and the default model. */
export const runSetting = (store: Store, connectorId: string, field: "runtimeMode" | "model", value: string) =>
  field === "runtimeMode"
    ? { runtimeMode: RUNTIME_MODES.find((m) => m === value) ?? "auto" }
    : { model: store.models[connectorId]?.find((x) => modelKey(x.selection) === value)?.selection ?? null }

// Derived data for views and update functions. Pure. The platform-free part lives in @nawah/client.
import { orderedRooms } from "@nawah/client"
import type { Store } from "@nawah/client"
import type { Answers, Message as ChatMessage, ModelSelection, Question, RuntimeMode } from "@nawah/contracts"
import type { Model, Ui } from "./model.ts"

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

/** The open Group shows its rooms sidebar (w-64, 256 px) once it has 2+ rooms. */
export const roomsShown = (model: Model) => {
  const route = model.route
  const group = route._tag === "Group" || route._tag === "Room" ? model.store.groups[route.params.groupId] : undefined
  return group !== undefined && orderedRooms(group).length > 1 ? group : undefined
}

/** The thread panel's width: at least 320 px, at most what leaves the main pane 360 px beside the list and rooms. */
export const fitThreadWidth = (model: Model, width: number) => {
  const cap = model.windowWidth - model.ui.listWidth - (roomsShown(model) ? 256 : 0) - 360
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
export const threadName = (root: ChatMessage) => root.threadTitle ?? root.body.trim().split("\n")[0]!.trim()

export const RUNTIME_MODES: ReadonlyArray<RuntimeMode> = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
]

/** A model's value in a select; "" is the project's default. */
export const modelKey = (m: ModelSelection | null) => (m ? `${m.instanceId}/${m.model}` : "")

/** A Bot form's mode or model control, as the field it sets. Unknown values fall back to Auto and the default model. */
export const runSetting = (store: Store, connectorId: string, field: "runtimeMode" | "model", value: string) =>
  field === "runtimeMode"
    ? { runtimeMode: RUNTIME_MODES.find((m) => m === value) ?? "auto" }
    : { model: store.models[connectorId]?.find((x) => modelKey(x.selection) === value)?.selection ?? null }

type Draft = Ui["answering"][string]

/** The answers to send, or null while a question has none. Free text wins over a single pick. */
export const answersOf = (questions: ReadonlyArray<Question>, draft: Draft | undefined): Answers | null => {
  const out: Record<string, string | ReadonlyArray<string>> = {}
  for (const q of questions) {
    const d = draft?.[q.id]
    const custom = d?.custom.trim() ?? ""
    const picked = d?.picked ?? []
    const answer = q.multiSelect ? [...picked, ...(custom ? [custom] : [])] : custom || picked[0]
    if (answer === undefined || answer.length === 0) return null
    out[q.id] = answer
  }
  return out
}

/** A click on an option: picks it for a single question (dropping free text), toggles it for a multiSelect. */
export const pickAnswer = (q: Question, d: Draft[string] | undefined, value: string): Draft[string] => {
  const picked = d?.picked ?? []
  if (!q.multiSelect) return { picked: [value], custom: "" }
  return {
    picked: picked.includes(value) ? picked.filter((v) => v !== value) : [...picked, value],
    custom: d?.custom ?? "",
  }
}

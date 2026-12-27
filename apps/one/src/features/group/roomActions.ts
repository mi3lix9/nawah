// What the Rooms screens do. Each reloads the Group, so every list of its Rooms agrees.
import { markConversationRead, type OverwriteChange } from "@nawah/client"
import type { GroupId, Overwrite, OverwriteScope, Room, RoomKind, RoomWithUnread } from "@nawah/contracts"
import { useMemo } from "react"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { useToast } from "../../ui/index.ts"
import { reloadGroup } from "./data.ts"
import { editsBy } from "./edits.ts"
import { changeOverwrites } from "./overwrites.ts"

interface NewRoom {
  readonly name: string
  readonly kind: RoomKind
  readonly sectionId: string | null
  /** null: everyone sees it. */
  readonly only: { readonly roleIds: ReadonlyArray<string>; readonly memberIds: ReadonlyArray<string> } | null
}

/** Reads these Rooms, here at once and then on the server. */
export const markRoomsRead = (session: Session, rooms: ReadonlyArray<RoomWithUnread>) => {
  for (const { room } of rooms) {
    const id = room.conversationId
    const s = session.getState().store
    const known = Math.max(s.conversations[id]?.lastReadSeq ?? 0, s.messages[id]?.at(-1)?.seq ?? 0)
    session.update((st) => markConversationRead(st, id, known))
    session.call("conversations.markRead", { conversationId: id, seq: 2_147_483_647 }).catch(() => {})
  }
}

/** A new tag has no id yet. */
export type TagDraft = { readonly id: string | null; readonly name: string }
type RoomDraft = Pick<Room, "name" | "topic" | "icon"> & { readonly tags: ReadonlyArray<TagDraft> }
const sameTags = (a: ReadonlyArray<TagDraft>, b: ReadonlyArray<TagDraft>) =>
  a.length === b.length && a.every((x, i) => x.id === b[i]!.id && x.name === b[i]!.name)

/** The server takes a Room's name and topic whole: each change is made on the Room as the one before it left it. */
const rooms = editsBy<Session, RoomDraft>((session, roomId) => {
  const get = () => {
    const views = Object.values(session.getState().store.groups)
    return views.flatMap((v) => v.rooms).find((r) => r.room.id === roomId)?.room as Room
  }
  return {
    get,
    show: () => {},
    send: async (next, was) => {
      const room = await session.call("groups.updateRoom", {
        roomId: roomId as never,
        name: next.name,
        topic: next.topic,
        ...(next.icon === was.icon ? {} : { icon: next.icon }),
        ...(sameTags(next.tags, was.tags) ? {} : { tags: next.tags }),
      })
      await reloadGroup(session, room.groupId)
      return room
    },
    read: async () => {
      await reloadGroup(session, get().groupId)
      return get()
    },
  }
})

const make = (session: Session, toast: (text: string) => void, groupId: GroupId) => {
  /** Whether it was saved; a failure says why. */
  const done = async (call: Promise<unknown>): Promise<boolean> => {
    try {
      await call
      await reloadGroup(session, groupId)
      return true
    } catch (e) {
      toast((e as Error).message)
      return false
    }
  }
  return {
    /** Rejects with the server's words, for the form to say them by the name. */
    addRoom: async (r: NewRoom) => {
      const room = await session.call("groups.createRoom", {
        groupId,
        name: r.name.trim(),
        sectionId: r.sectionId as never,
        topic: null,
        icon: null,
        kind: r.kind,
        ...(r.only ? { private: { roleIds: r.only.roleIds as never, memberIds: r.only.memberIds as never } } : {}),
      })
      await reloadGroup(session, groupId)
      return room
    },
    saveRoom: (roomId: string, edit: (room: RoomDraft) => RoomDraft): Promise<boolean> =>
      rooms(session, roomId)
        .change(edit)
        .then((e) => {
          if (e) toast(e.message)
          return e === null
        }),
    moveRoom: (roomId: string, sectionId: string | null, position: number) =>
      done(session.call("groups.moveRoom", { roomId: roomId as never, sectionId: sectionId as never, position })),
    deleteRoom: (roomId: string) => done(session.call("groups.deleteRoom", { roomId: roomId as never })),
    addSection: (name: string) => done(session.call("groups.createSection", { groupId, name })),
    renameSection: (sectionId: string, name: string) =>
      done(session.call("groups.updateSection", { sectionId: sectionId as never, name })),
    deleteSection: (sectionId: string) => done(session.call("groups.deleteSection", { sectionId: sectionId as never })),
    /** What is different here for one role or person: shown at once, on the rows as they are when its turn comes. */
    setAccess: async (scope: OverwriteScope, change: (rows: ReadonlyArray<Overwrite>) => OverwriteChange) => {
      const e = await changeOverwrites(session, scope, change)
      if (e) toast(e.message)
      else await reloadGroup(session, groupId)
    },
  }
}

export const useRoomActions = (groupId: GroupId) => {
  const session = useSession()
  const toast = useToast()
  return useMemo(() => make(session, toast, groupId), [session, toast, groupId])
}

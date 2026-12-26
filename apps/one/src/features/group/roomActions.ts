// What the Rooms screens do. Each reloads the Group, so every list of its Rooms agrees.
import { markConversationRead, type OverwriteChange, setOverwrites } from "@nawah/client"
import type { GroupId, OverwriteScope, RoomKind, RoomWithUnread } from "@nawah/contracts"
import { useMemo } from "react"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { useToast } from "../../ui/index.ts"
import { reloadGroup } from "./data.ts"

export interface NewRoom {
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
    saveRoom: (
      room: RoomWithUnread["room"],
      patch: {
        name?: string
        topic?: string | null
        icon?: string | null
        tags?: ReadonlyArray<{ id: string | null; name: string }>
      },
    ) =>
      done(
        session.call("groups.updateRoom", {
          roomId: room.id,
          name: room.name,
          topic: room.topic,
          icon: room.icon,
          ...(patch as object),
        }),
      ),
    moveRoom: (roomId: string, sectionId: string | null, position: number) =>
      done(session.call("groups.moveRoom", { roomId: roomId as never, sectionId: sectionId as never, position })),
    deleteRoom: (roomId: string) => done(session.call("groups.deleteRoom", { roomId: roomId as never })),
    addSection: (name: string) => done(session.call("groups.createSection", { groupId, name })),
    renameSection: (sectionId: string, name: string) =>
      done(session.call("groups.updateSection", { sectionId: sectionId as never, name })),
    deleteSection: (sectionId: string) => done(session.call("groups.deleteSection", { sectionId: sectionId as never })),
    /** One after another: closing a Room lets me in before it keeps everyone out. */
    setAccess: async (scope: OverwriteScope, changes: ReadonlyArray<OverwriteChange>) => {
      try {
        for (const c of changes) {
          const list = await session.call("overwrites.set", { scope, ...c } as never)
          session.update((s) => setOverwrites(s, scope, list))
        }
        await reloadGroup(session, groupId)
      } catch (e) {
        toast((e as Error).message)
        const list = await session.call("overwrites.get", { scope }).catch(() => null)
        if (list) session.update((s) => setOverwrites(s, scope, list))
      }
    },
  }
}

export const useRoomActions = (groupId: GroupId) => {
  const session = useSession()
  const toast = useToast()
  return useMemo(() => make(session, toast, groupId), [session, toast, groupId])
}

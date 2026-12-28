// What can be done with a Room, the same from its row and from its own top bar; and the two questions it asks: for how
// long to mute it, and whether to delete it.
import { can, type GroupView } from "@nawah/client"
import type { RoomWithUnread } from "@nawah/contracts"
import { useState } from "react"
import { openGroupSettings, replace, roomHref } from "../../app/nav.ts"
import { groupHref } from "../../app/route.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Confirm, type MenuItem, type MenuTitle } from "../../ui/index.ts"
import { useRowActions } from "../shell/rowActions.ts"
import { MuteSheet, useNotify } from "./MuteSheet.tsx"
import { markRoomsRead, useRoomActions } from "./roomActions.ts"
import { RoomGlyph } from "./RoomIcon.tsx"

const keep = (items: ReadonlyArray<MenuItem | null | false>): ReadonlyArray<MenuItem> =>
  items.filter((x): x is MenuItem => x !== null && x !== false)

/** `first`: what always comes; `admin`: what changes the Room; `remove`: what takes it away. */
export const useRoomMenu = (view: GroupView, r: RoomWithUnread, active: boolean) => {
  const session = useSession()
  const { copyLink } = useRowActions()
  const act = useRoomActions(view.group.id)
  const notify = useNotify(view.group.id, r)
  const [deleting, setDeleting] = useState(false)
  /** null: not opened yet, so a long list holds no sheet per Room. */
  const [muting, setMuting] = useState<boolean | null>(null)
  const { room } = r
  const muted = notify?.muted === true
  const manage = can(view.myPermissions, "ManageRooms")
  const roles = can(view.myPermissions, "ManageRoles")
  const title: MenuTitle = { lead: <RoomGlyph icon={room.icon} kind={room.kind} size={20} />, name: room.name }
  const pick = (v: string) => {
    if (v === "read") markRoomsRead(session, [r])
    else if (v === "copy") copyLink(roomHref(view.group.id, room.id))
    else if (v === "mute") {
      if (muted) notify?.mute(null)
      else setMuting(true)
    } else if (v === "settings") openGroupSettings(view.group.id, "rooms", room.id)
    else if (v === "can") openGroupSettings(view.group.id, "rooms", room.id, "can")
    else if (v === "order") openGroupSettings(view.group.id, "rooms")
    else if (v === "delete") setDeleting(true)
  }
  return {
    notify,
    title,
    pick,
    mute: () => pick("mute"),
    first: keep([
      r.unread && { value: "read", label: t("gs.markRead"), icon: "check" },
      { value: "copy", label: t("gs.copyLink"), icon: "link" },
      notify && {
        value: "mute",
        label: t(muted ? "gs.unmute" : "gs.mute"),
        icon: muted ? "bell" : "bellOff",
        leads: !muted,
      },
    ]),
    admin: keep([
      (manage || roles) && {
        value: "settings",
        label: t("gs.roomSettings"),
        icon: "gear",
        leads: true,
        separated: true,
      },
      roles && { value: "can", label: t("gs.roomCan"), icon: "shield", leads: true },
      manage && view.rooms.length > 1 && { value: "order", label: t("gs.orderRooms"), icon: "bullets", leads: true },
    ]),
    remove: keep([
      manage &&
        view.rooms.length > 1 && {
          value: "delete",
          label: t("gs.deleteRoom"),
          icon: "trash",
          danger: true,
          separated: true,
        },
    ]),
    sheets: (
      <>
        {muting === null ? null : (
          <MuteSheet groupId={view.group.id} room={r} open={muting} onClose={() => setMuting(false)} />
        )}
        <Confirm
          open={deleting}
          onClose={() => setDeleting(false)}
          title={t("gs.deleteRoomTitle", { name: room.name })}
          text={t("gs.deleteRoomText")}
          action={t("gs.deleteRoom")}
          icon="trash"
          onConfirm={() => {
            if (active) void replace(groupHref(view.group.id))
            void act.deleteRoom(room.id)
          }}
        />
      </>
    ),
  }
}

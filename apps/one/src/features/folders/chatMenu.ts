// The chat row's folder items (Telegram's): Pin / Unpin in the open folder, Mute › or Unmute, Add to folder › with a
// check on the folders it shows in, and inside a folder "Remove from <name>".
import {
  canCreateFolder,
  emptyDraft,
  folderById,
  folderCtx,
  homeRowRef,
  inFolder,
  isPinned,
  isWorkspace,
  MUTE_CHOICES,
  type MuteFor,
  rowMuted,
  type Store,
} from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import type { MenuItem } from "../../ui/index.ts"
import type { useFolderActions } from "./actions.ts"

/** Items for `row` while `folderId` (null: All chats) is open. */
export const chatFolderItems = (store: Store, row: HomeRow, folderId: string | null, now: number): Array<MenuItem> => {
  const ref = homeRowRef(row)
  const folder = folderById(store, folderId)
  const ctx = folderCtx(store, now)
  const pinned = isPinned(store, folder?.id ?? null, ref)
  const mute: MenuItem = rowMuted(row, now)
    ? { value: "f:unmute", label: t("mute.unmute"), icon: "bell" }
    : {
        value: "f:mute",
        label: t("mute.title"),
        icon: "bellOff",
        children: MUTE_CHOICES.map((c) => ({ value: `f:mute:${c}`, label: t(`mute.${c}`) })),
      }
  // A workspace's list has no folders and no pins: only the latest activity orders it.
  if (isWorkspace(store)) return [mute]
  return [
    {
      value: pinned ? "f:unpin" : "f:pin",
      label: t(pinned ? "folders.unpin" : "folders.pin"),
      icon: pinned ? "pinOff" : "pin",
    },
    mute,
    {
      value: "f:add",
      label: t("folders.addTo"),
      icon: "folder",
      children: [
        ...store.folders.folders.map((f) => ({
          value: `f:in:${f.id}`,
          label: f.emoji ? `${f.emoji} ${f.name}` : f.name,
          checked: inFolder(row, f, ctx),
        })),
        ...(canCreateFolder(store)
          ? [
              {
                value: "f:new",
                label: t("folders.new"),
                icon: "plus" as const,
                separated: store.folders.folders.length > 0,
              },
            ]
          : []),
      ],
    },
    ...(folder
      ? [{ value: "f:out", label: t("folders.removeFrom", { name: folder.name }), icon: "folderMinus" as const }]
      : []),
  ]
}

/** Runs a picked `f:` item; false when the value isn't one of them. */
export const pickChatFolderItem = (
  value: string,
  o: {
    readonly store: Store
    readonly row: HomeRow
    readonly folderId: string | null
    readonly now: number
    readonly act: ReturnType<typeof useFolderActions>
  },
): boolean => {
  if (!value.startsWith("f:")) return false
  const ref = homeRowRef(o.row)
  const folder = folderById(o.store, o.folderId)
  const [, what, arg] = value.split(":")
  switch (what) {
    case "pin":
    case "unpin":
      void o.act.pin(folder?.id ?? null, ref, what === "pin")
      break
    case "mute":
      if (arg) void o.act.mute(ref, arg as MuteFor)
      break
    case "unmute":
      void o.act.mute(ref, null)
      break
    case "in": {
      const f = folderById(o.store, arg ?? null)
      if (f) void o.act.setChat(f.id, ref, !inFolder(o.row, f, folderCtx(o.store, o.now)))
      break
    }
    case "new":
      openSheet({ _tag: "EditFolder", folderId: null, preset: { ...emptyDraft(), include: [ref] } })
      break
    case "out":
      if (folder) void o.act.setChat(folder.id, ref, false)
      break
  }
  return true
}

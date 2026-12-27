// Over the chats: All chats, Unread, then my Folders, and the way to edit them. A swipe on the row, or a tap, changes
// which chats show. A Folder's own menu is on a right click or a long press; the same is in Edit Folders.
import { folderUnread, type Store } from "@nawah/client"
import type { Folder } from "@nawah/contracts"
import { Gestures, useGesture } from "one/gestures"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { dir } from "../../app/appearance.ts"
import { navigate, settingsHref } from "../../app/nav.ts"
import { openSheet, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { Chip, cn, Confirm, ContextMenu, IconButton } from "../../ui/index.ts"
import { byMouse, haptic, reducedMotion, useRefs } from "../../motion/index.ts"
import { useFolderActions } from "./actions.ts"
import { folderStep } from "./step.ts"

const UNREAD = "unread"

/** A tab of the Feed's own row. */
export const tabClass = (active: boolean) =>
  cn(
    "inline-flex min-h-hit shrink-0 items-center gap-1.5 rounded-pill px-3 text-sub font-medium whitespace-nowrap",
    active ? "bg-ink text-bg" : "text-ink",
  )

export const FolderTabs = ({
  store,
  folderId,
  unread,
  now,
  before,
}: {
  store: Store
  /** The open Folder; null: All chats. */
  folderId: string | null
  /** Only unread chats show. */
  unread: boolean
  now: number
  before?: ReactNode
}) => {
  const act = useFolderActions()
  const row = useRef<HTMLDivElement | null>(null)
  // All chats, Unread, then each Folder: the order they stand in.
  const stops = [null, UNREAD, ...store.folders.folders.map((f) => f.id as string)]
  const at = unread ? 1 : Math.max(0, stops.indexOf(folderId))
  const go = (to: number) => {
    const next = stops[to]
    if (next === undefined) return
    haptic("select")
    setUi(next === UNREAD ? { listKind: "unread", folderId: null } : { folderId: next, listKind: "all" })
  }
  const swipe = useGesture(
    Gestures.pan({
      activeOffsetX: [-16, 16],
      failOffsetY: [-12, 12],
      onEnd: (e, done) => {
        if (!done || byMouse()) return
        const step = folderStep(e.translation.x * (dir === "rtl" ? -1 : 1), e.velocity.x * (dir === "rtl" ? -1 : 1))
        if (step !== 0) go(at + step)
      },
    }),
  )
  const both = useRefs(row, swipe)
  // The open one is always in view: the row moves with it.
  useEffect(() => {
    const chip = row.current?.querySelector?.('[aria-pressed="true"]') as {
      scrollIntoView?: (o: object) => void
    } | null
    chip?.scrollIntoView?.({ inline: "center", block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" })
  }, [at])
  const [deleting, setDeleting] = useState<Folder | null>(null)
  const pick = (f: Folder, v: string) => {
    switch (v) {
      case "edit":
        return openSheet({ _tag: "EditFolder", folderId: f.id })
      case "add":
        return openSheet({ _tag: "EditFolder", folderId: f.id, pick: "include" })
      case "read":
        return void act.markAllRead(f.id)
      case "reorder":
        return void navigate(settingsHref("folders"))
      case "delete":
        return setDeleting(f)
    }
  }
  const count = (id: string | null) => {
    const n = folderUnread(store, id, now)
    return n > 0 ? { count: n, countLabel: t("folders.tab", { name: "", count: n }).replace(/^[,،]\s*/, "") } : {}
  }
  return (
    <div className="flex items-center pe-2">
      <div
        ref={both}
        role="group"
        aria-label={t("folders.bar")}
        className="no-scrollbar fade-end flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden px-3 py-1 short:py-0"
        // A finger changes the Folder; a wheel or a trackpad scrolls the row.
        style={{ scrollbarWidth: "none", touchAction: "pan-y" }}
      >
        {before}
        <Chip
          quiet
          label={t("folders.all")}
          on={folderId === null && !unread}
          onClick={() => setUi({ folderId: null, listKind: "all" })}
        />
        <Chip
          quiet
          label={t("list.unread")}
          on={unread}
          {...count(folderId)}
          onClick={() => setUi({ listKind: unread ? "all" : "unread" })}
        />
        {store.folders.folders.map((f) => (
          <ContextMenu
            key={f.id}
            label={t("folders.menu")}
            className="flex shrink-0 outline-none"
            items={[
              { value: "edit", label: t("folders.editOne"), icon: "edit" },
              { value: "add", label: t("folders.addChats"), icon: "plus" },
              { value: "read", label: t("folders.markAllRead"), icon: "checkCheck" },
              { value: "reorder", label: t("folders.reorder"), icon: "arrowUpDown" },
              { value: "delete", label: t("folders.delete"), icon: "trash", danger: true, separated: true },
            ]}
            onPick={(v) => pick(f, v)}
          >
            <Chip
              quiet
              label={f.emoji ? `${f.emoji} ${f.name}` : f.name}
              on={folderId === f.id && !unread}
              onClick={() => setUi({ folderId: f.id, listKind: "all" })}
            />
          </ContextMenu>
        ))}
      </div>
      <IconButton label={t("list.editFolders")} icon="folder" onClick={() => void navigate(settingsHref("folders"))} />
      <Confirm
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t("folders.deleteName", { name: deleting?.name ?? "" })}
        text={t("folders.deleteBody")}
        action={t("folders.delete")}
        icon="trash"
        onConfirm={() => deleting && void act.remove(deleting.id)}
      />
    </div>
  )
}

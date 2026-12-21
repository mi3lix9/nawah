// The folder bar under the search pill (Telegram's tabs): All chats, then each folder with its emoji, name and unread
// count; the last item opens Settings › Chat folders. Right click or a long press on a folder opens its menu. One
// component on desktop, phone web and Android.
import { folderUnread, type Store } from "@nawah/client"
import type { Folder } from "@nawah/contracts"
import { useState } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { openSheet, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { AlertDialog, cn, ContextMenu, Icon } from "../../ui/index.ts"
import { useFolderActions } from "./actions.ts"

/** A folder tab (Chats, and the Feed's folders). */
export const tabClass = (active: boolean) =>
  cn(
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] whitespace-nowrap max-md:h-9 max-md:px-3.5 max-md:text-[15px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]",
    active
      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
      : "font-medium text-[var(--ink-2)] hover:bg-[var(--hover)] hover:text-[var(--ink)]",
  )

const Count = ({ n, active }: { n: number; active: boolean }) =>
  n > 0 ? (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] font-semibold max-md:h-5 max-md:min-w-5 max-md:text-[12px]",
        active ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "bg-[var(--rule-strong)] text-[var(--ink-2)]",
      )}
    >
      {n}
    </span>
  ) : null

const Tab = ({
  label,
  emoji,
  count,
  active,
  onClick,
}: {
  label: string
  emoji: string | null
  count: number
  active: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    aria-label={count > 0 ? t("folders.tab", { name: label, count }) : label}
    className={tabClass(active)}
    onClick={onClick}
  >
    {emoji ? <span aria-hidden="true">{emoji}</span> : null}
    <span dir="auto">{label}</span>
    <Count n={count} active={active} />
  </button>
)

/** `folderId`: the open folder (null: All chats). Shown only when I have at least one folder. */
export const FolderTabs = ({ store, folderId, now }: { store: Store; folderId: string | null; now: number }) => {
  const act = useFolderActions()
  const [deleting, setDeleting] = useState<Folder | null>(null)
  const folders = store.folders.folders
  if (folders.length === 0) return null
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
  return (
    <>
      <div
        role="tablist"
        aria-label={t("folders.bar")}
        className="flex shrink-0 items-center gap-1 overflow-x-auto overflow-y-hidden px-3 pb-2 [scrollbar-width:none]"
        // The row scrolls sideways without a bar, like Telegram's.
        style={{ scrollbarWidth: "none" }}
      >
        <Tab
          label={t("folders.all")}
          emoji={null}
          count={folderUnread(store, null, now)}
          active={folderId === null}
          onClick={() => setUi({ folderId: null })}
        />
        {folders.map((f) => (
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
            <Tab
              label={f.name}
              emoji={f.emoji}
              count={folderUnread(store, f.id, now)}
              active={folderId === f.id}
              onClick={() => setUi({ folderId: f.id })}
            />
          </ContextMenu>
        ))}
        <button
          type="button"
          aria-label={t("folders.edit")}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          onClick={() => void navigate(settingsHref("folders"))}
        >
          <Icon name="more" size={16} />
        </button>
      </div>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(o) => (o ? undefined : setDeleting(null))}
        title={t("folders.deleteName", { name: deleting?.name ?? "" })}
        description={t("folders.deleteBody")}
        confirmLabel={t("folders.delete")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => {
          if (deleting) void act.remove(deleting.id)
          setDeleting(null)
        }}
      />
    </>
  )
}

// Selecting chats: how many at the top, and what to do with them at the bottom, in the tabs' place.
import {
  folderCtx,
  homeRowKey,
  homeRowRef,
  inFolder,
  isPinned,
  isWorkspace,
  MUTE_CHOICES,
  type MuteFor,
} from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, type IconName, Menu } from "../../ui/index.ts"
import { pressRow } from "../../ui/press.ts"
import { useFolderActions } from "../folders/actions.ts"
import { useRowActions } from "./rowActions.ts"

const done = () => setUi({ picking: null })

export const PickHead = ({ count }: { count: number }) => (
  <header className="flex shrink-0 items-center px-3 pt-3 pb-2 short:pt-1.5 short:pb-0.5">
    <Button variant="ghost" className="-ms-2 text-accent-text" onClick={done}>
      {t("common.cancel")}
    </Button>
    <h1 role="status" className="m-0 min-w-0 flex-1 text-center text-name font-bold">
      {t("list.selected", { count })}
    </h1>
    <span className="w-19 shrink-0" />
  </header>
)

const tool = cn(
  "flex min-h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-control text-tiny font-medium text-ink disabled:opacity-50",
  pressRow,
)
const face = (icon: IconName, label: string) => (
  <>
    <Icon name={icon} size={22} />
    <span className="max-w-full truncate">{label}</span>
  </>
)

export const PickBar = ({
  rows,
  picked,
  folderId,
  now,
}: {
  rows: ReadonlyArray<HomeRow>
  picked: ReadonlyArray<string>
  folderId: string | null
  now: number
}) => {
  const { store } = useSessionState()
  const act = useRowActions()
  const folders = useFolderActions()
  const chosen = rows.filter((r) => picked.includes(homeRowKey(r)))
  const company = isWorkspace(store)
  const none = chosen.length === 0
  const allPinned = !none && chosen.every((r) => isPinned(store, folderId, homeRowRef(r)))
  const run = (f: () => void) => () => {
    f()
    done()
  }
  return (
    <div
      role="toolbar"
      aria-label={t("list.actions")}
      className="flex shrink-0 gap-1 border-t border-glass-border p-1 max-md:pb-[max(4px,env(safe-area-inset-bottom))]"
    >
      {company ? null : (
        <button
          type="button"
          disabled={none}
          className={tool}
          onClick={run(() => act.pin(chosen, folderId, !allPinned))}
        >
          {face(allPinned ? "pinOff" : "pin", t(allPinned ? "folders.unpin" : "folders.pin"))}
        </button>
      )}
      <Menu
        label={t("mute.title")}
        side="top"
        align="center"
        items={MUTE_CHOICES.map((c) => ({ value: c, label: t(`mute.${c}`) }))}
        onPick={(v) => run(() => act.mute(chosen, v as MuteFor))()}
        trigger={
          <button type="button" disabled={none} className={tool}>
            {face("bellOff", t("mute.title"))}
          </button>
        }
      />
      <button type="button" disabled={none} className={tool} onClick={run(() => act.markRead(chosen))}>
        {face("checkCheck", t("list.read"))}
      </button>
      {company || store.folders.folders.length === 0 ? null : (
        <Menu
          label={t("folders.addTo")}
          side="top"
          items={store.folders.folders.map((f) => ({
            value: f.id as string,
            label: f.emoji ? `${f.emoji} ${f.name}` : f.name,
            checked: !none && chosen.every((r) => inFolder(r, f, folderCtx(store, now))),
          }))}
          onPick={(id) => {
            const f = store.folders.folders.find((x) => x.id === id)
            if (!f) return
            const out = chosen.every((r) => inFolder(r, f, folderCtx(store, now)))
            void (async () => {
              // One after another: each answer is the whole Folder.
              for (const r of chosen) await folders.setChat(id, homeRowRef(r), !out)
            })()
            done()
          }}
          trigger={
            <button type="button" disabled={none} className={tool}>
              {face("folder", t("list.folder"))}
            </button>
          }
        />
      )}
    </div>
  )
}

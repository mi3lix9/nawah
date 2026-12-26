// Choosing several messages: what is chosen, the bar that counts them, and what can be done with them.
import { copyText, directory, oldestFirst, selectable, type Store, timeLabel, whoOf } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { One } from "one"
import { openSheet, setUi, type Ui, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, type IconName, press, useToast } from "../../ui/index.ts"
import { GlassFill } from "../../ui/GlassFill"
import { findMessage } from "./message/find.ts"
import { mayDelete, mayHide } from "./message/may.ts"
import { BarGlass } from "./topbar.tsx"

/** `ids` that are loaded and still selectable (not deleted or streaming since), oldest first. */
export const stillSelectable = (store: Store, ids: ReadonlyArray<string>): Array<ChatMessage> =>
  oldestFirst(ids.map((id) => findMessage(store, id)).filter((m): m is ChatMessage => m !== undefined && selectable(m)))

/** The selection, only while `where` (the pane's conversation or Thread) is where it began; else null. The one way to
 *  read `ui.selecting`. */
export const activeSelection = (selecting: Ui["selecting"], where: string | null): Ui["selecting"] =>
  selecting?.where === where ? selecting : null

/** The chosen messages in this pane, oldest first; null when not choosing here. */
export const useSelected = (pane: "main" | "thread", where: string | null): Array<ChatMessage> | null => {
  const { store } = useSessionState()
  const s = activeSelection(
    useUi((u) => u.selecting),
    where,
  )
  return s && s.pane === pane ? stillSelectable(store, s.ids) : null
}

/** In the top bar's place while choosing. */
export const SelectBar = ({ count }: { count: number }) => (
  <BarGlass data-select-bar="">
    <button
      type="button"
      aria-label={t("select.cancel")}
      className={cn("min-h-hit shrink-0 rounded-pill px-3 text-sub font-semibold text-accent-text", press)}
      onClick={() => setUi({ selecting: null })}
    >
      {t("common.cancel")}
    </button>
    <h2 aria-live="polite" className="m-0 min-w-0 flex-1 truncate pe-18 text-center text-name font-semibold">
      {t("select.count", { count })}
    </h2>
  </BarGlass>
)

const Tool = ({
  icon,
  label,
  disabled,
  danger = false,
  onClick,
}: {
  icon: IconName
  label: string
  disabled: boolean
  danger?: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    disabled={disabled}
    className={cn(
      "flex min-h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-card text-tiny font-medium disabled:opacity-45",
      danger ? "text-danger" : "text-ink",
      press,
    )}
    onClick={onClick}
  >
    <Icon name={icon} size={22} />
    <span className="truncate">{label}</span>
  </button>
)

/** In the composer's place while choosing. */
export const SelectTools = ({ list }: { list: ReadonlyArray<ChatMessage> }) => {
  const { store } = useSessionState()
  const toast = useToast()
  const none = list.length === 0
  const ids = list.map((m) => m.id as string)
  const copy = () => {
    const dir = directory(store)
    const text = copyText(list, (id) => whoOf(dir, id).name, timeLabel)
    setUi({ selecting: null })
    One.Clipboard.setString(text).then(
      (ok) => toast(ok === false ? t("copyFailed") : t("common.copied")),
      () => toast(t("copyFailed")),
    )
  }
  return (
    <div
      role="toolbar"
      aria-label={t("talk.selected")}
      data-glass=""
      className="glass relative mx-2 mb-2 flex gap-1 rounded-sheet p-1"
    >
      <GlassFill radius={28} strong />
      <Tool icon="copy" label={t("select.copy")} disabled={none} onClick={copy} />
      <Tool
        icon="forward"
        label={t("select.forward")}
        disabled={none}
        onClick={() => openSheet({ _tag: "Forward", ids })}
      />
      <Tool
        icon="trash"
        label={t("select.delete")}
        danger
        disabled={none || !list.every((m) => mayDelete(store, m) || mayHide(store, m))}
        onClick={() => openSheet({ _tag: "DeleteMessages", ids })}
      />
    </div>
  )
}

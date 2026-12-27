// One line over the chats while something is not as usual: no connection, or Do not disturb.
import { myStatus } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon } from "../../ui/index.ts"
import { useStatusActions } from "../status/actions.ts"

const bar = "mx-3 mb-2 flex min-h-hit items-center gap-2 rounded-control bg-field px-4 text-sub text-ink-2"

export const ConnectionBar = () => {
  const { connection, chats } = useSessionState()
  if (connection !== "offline" || chats === "failed") return null
  return (
    <p role="status" className={`${bar} mt-0`}>
      <Icon name="info" size={18} />
      {t("list.offline")}
    </p>
  )
}

export const DndBar = () => {
  const { store } = useSessionState()
  const status = useStatusActions()
  if (!store.me || !myStatus(store, store.me).dnd) return null
  return (
    <div className={`${bar} pe-0`}>
      <Icon name="moon" size={18} />
      <span className="min-w-0 flex-1 truncate">{t("presence.dnd")}</span>
      <Button variant="ghost" className="text-accent-text" onClick={() => void status.setDnd(false)}>
        {t("list.dndEnd")}
      </Button>
    </div>
  )
}

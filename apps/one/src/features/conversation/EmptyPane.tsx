// The conversation pane with nothing picked: what to do, on a card over the wallpaper.
import { isWorkspace } from "@nawah/client"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Empty } from "../../ui/index.ts"
import { homeTab } from "../shell/tabs.ts"
import { FirstChats } from "../onboarding/FirstChats.tsx"

export const EmptyPane = () => {
  const { store } = useSessionState()
  const workspace = isWorkspace(store)
  if (!workspace && store.me !== null && store.home.length === 0) return <FirstChats card />
  return (
    <div className="flex min-h-0 flex-1 flex-col p-4">
      <h1 className="sr-only">{homeTab(store).label}</h1>
      <div className="glass m-auto max-w-full rounded-sheet">
        <Empty
          icon="chat"
          title={t(workspace ? "ws.pick" : "pickChat")}
          action={
            <Button variant="main" onClick={() => setUi({ newOpen: true })}>
              {t(workspace ? "title.new" : "newChat")}
            </Button>
          }
        />
      </div>
    </div>
  )
}

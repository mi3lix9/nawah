// Beside the Contacts with nobody picked: what to do, on a card over the wallpaper.
import { isWorkspace } from "@nawah/client"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Empty } from "../../ui/index.ts"
import { EmptyPane } from "../conversation/EmptyPane.tsx"

export const NobodyPicked = () =>
  isWorkspace(useSessionState().store) ? (
    <EmptyPane />
  ) : (
    <div className="flex min-h-0 flex-1 flex-col p-4">
      <h1 className="sr-only">{t("contacts.title")}</h1>
      <div className="glass m-auto w-full max-w-95 rounded-sheet">
        <Empty
          icon="contacts"
          title={t("con.pick")}
          text={t("con.pickText")}
          action={
            <Button variant="main" onClick={() => openSheet({ _tag: "AddPerson" })}>
              {t("con.add")}
            </Button>
          }
        />
      </div>
    </div>
  )

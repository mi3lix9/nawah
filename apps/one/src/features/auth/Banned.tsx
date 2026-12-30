// Somebody banned, after a right password: why, and the one appeal, which they send from here since they can't sign in.
import type { MyDecision, ServerInfo } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import { Button } from "../../ui/index.ts"
import { MyDecisionCard } from "../reports/MinePage.tsx"
import { StartIcon, StartPage } from "./StartPage.tsx"

export const Banned = ({
  info,
  ban,
  email,
  password,
  onLeave,
}: {
  info: ServerInfo
  ban: MyDecision
  email: string
  password: string
  onLeave: () => void
}) => {
  const auth = useAuth()
  const [d, setD] = useState(ban)
  const appeal = (text: string) =>
    auth.appealBan({ email, password, text }).then((next) => {
      // Not banned any more: signing in works again.
      if (next === null) onLeave()
      else setD(next)
    })
  return (
    <StartPage
      info={info}
      words
      art={<StartIcon name="ban" />}
      title={t("report.bannedTitle")}
      sub=""
      acts={
        <Button wide onClick={onLeave}>
          {t("common.back")}
        </Button>
      }
    >
      <div className="[--bubble:var(--field)]">
        <MyDecisionCard d={d} onAppeal={appeal} />
      </div>
    </StartPage>
  )
}

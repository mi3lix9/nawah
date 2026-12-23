// Where a Bot of mine came from, for its profile and Bot settings: its template, a newer version when there is one, and
// a warning when the template was taken down. Nothing for a Bot made without one, or somebody else's.
import { loadTemplateUpdate, templateTakenDown } from "@nawah/client"
import type { Bot } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Shown } from "../new/TemplateText.tsx"
import { Note, SmallButton } from "./settings/parts.tsx"

export const TemplateNotice = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const from = bot.template
  const down = templateTakenDown(bot)
  const [newer, setNewer] = useState(false)
  const digest = from?.digest
  useEffect(() => {
    setNewer(false)
    // A file has no newer version, and one that was taken down gets none.
    if (digest === undefined || down || from?.ref._tag === "file") return
    let live = true
    session
      .run((call) => loadTemplateUpdate(call, bot.id))
      .then(
        (update) => live && setNewer(update !== null),
        () => {},
      )
    return () => {
      live = false
    }
  }, [session, bot.id, digest, down])
  if (!from) return null
  const name = (
    <span dir="auto" className="font-semibold">
      <Shown text={from.name} />
    </span>
  )
  if (down)
    return (
      <Note
        action={
          <SmallButton onClick={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "instructions" })}>
            {t("notice.check")}
          </SmallButton>
        }
      >
        {t("notice.from")} {name}. {t("notice.down")}
      </Note>
    )
  return (
    <Note
      tone="info"
      action={
        newer ? (
          <SmallButton onClick={() => openSheet({ _tag: "TemplateUpdate", botId: bot.id })}>
            {t("notice.see")}
          </SmallButton>
        ) : undefined
      }
    >
      {t("notice.from")} {name}
      {newer ? <span className="block text-[var(--ink-2)]">{t("notice.newer")}</span> : null}
    </Note>
  )
}

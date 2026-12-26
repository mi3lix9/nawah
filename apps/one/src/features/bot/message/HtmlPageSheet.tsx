// The HtmlPage sheet's body (apps/web/src/features/group/sheets.ts `HtmlPage`): a Bot's page, full screen.
import { directory, whoOf } from "@nawah/client"
import { useUi } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { findMessage } from "../../conversation/message/parts.tsx"
import { PageFrame } from "./PageFrame.tsx"

export const HtmlPageSheet = () => {
  const { store } = useSessionState()
  const s = useUi((u) => u.sheet)
  const m = s?._tag === "HtmlPage" ? findMessage(store, s.messageId) : undefined
  if (m?.kind !== "bot-html") return null
  const bot = iso(whoOf(directory(store), m.authorId).name)
  return (
    <>
      <PageFrame m={m} full />
      <p className="m-0 shrink-0 border-t border-rule px-4 py-2 text-meta text-muted">{t("page.about", { bot })}</p>
    </>
  )
}

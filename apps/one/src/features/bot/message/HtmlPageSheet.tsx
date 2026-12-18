// The HtmlPage sheet's body (apps/web/src/features/group/sheets.ts `HtmlPage`): a Bot's page, full screen.
import { useUi } from "../../../app/ui.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { findMessage } from "../../conversation/message/parts.tsx"
import { PageFrame } from "./PageFrame.tsx"

export const HtmlPageSheet = () => {
  const { store } = useSessionState()
  const s = useUi((u) => u.sheet)
  const m = s?._tag === "HtmlPage" ? findMessage(store, s.messageId) : undefined
  return m?.kind === "bot-html" ? <PageFrame m={m} full /> : null
}

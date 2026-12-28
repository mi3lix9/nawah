// My own settings for a Group's summaries (sheet `MySummaries`): opened from the summary itself, the chat's menu and
// the Group's Bot list. Each switch saves at once.
import { useState } from "react"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Row, RowGroup, useToast } from "../../ui/index.ts"
import { useLoad } from "../agents/data.ts"
import { NoRows } from "../bot/settings/parts.tsx"
import { loadMine, setMine } from "./data.ts"

/** `dailyStory` joins them with the story itself (specs/bot-summaries/SPEC.md §5). */
const CHOICES = [
  ["topics", "bullets"],
  ["nowLine", "chat"],
] as const

export const MySummariesSheet = ({ groupId }: { groupId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const load = useLoad(groupId, loadMine)
  const [state, setState] = useState<"saving" | "saved" | "failed" | null>(null)
  const mine = store.summaries.mine[groupId]
  const set = (choice: (typeof CHOICES)[number][0], on: boolean) => {
    setState("saving")
    setMine(session, groupId, { [choice]: on }).then(
      () => setState("saved"),
      (e: Error) => {
        setState("failed")
        toast(e.message)
      },
    )
  }
  return (
    <div className="flex flex-col gap-2 px-3 pb-3">
      {!mine ? (
        <NoRows load={mine === undefined ? load : null} empty={t("sum.noReader")} />
      ) : (
        <>
          <p className="m-0 px-1 text-sub text-pretty text-ink-2">{t("sum.mineLead", { bot: iso(mine.botName) })}</p>
          <RowGroup className="bg-field">
            {CHOICES.map(([c, icon]) => (
              <Row key={c} icon={icon} label={t(`sum.mine.${c}`)} on={mine[c]} onToggle={(on) => set(c, on)} />
            ))}
          </RowGroup>
          <p role="status" className="m-0 min-h-5 px-1 text-meta text-muted">
            {state ? t(`bs.save.${state}`) : ""}
          </p>
        </>
      )}
    </div>
  )
}

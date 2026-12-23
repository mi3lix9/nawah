// My own settings for a Group's summaries (sheet `MySummaries`): opened from the summary itself, the chat's menu and
// the Group's Bot list. Each switch saves at once.
import { useState } from "react"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { useLoad } from "../agents/data.ts"
import { List, NoRows, SwitchRow } from "../bot/settings/parts.tsx"
import { loadMine, setMine } from "./data.ts"

/** `dailyStory` joins them with the story itself (specs/bot-summaries/SPEC.md §5). */
const CHOICES = ["topics", "nowLine"] as const

export const MySummariesSheet = ({ groupId }: { groupId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const load = useLoad(groupId, loadMine)
  const [state, setState] = useState<"saving" | "saved" | "failed" | null>(null)
  const mine = store.summaries.mine[groupId]
  const set = (choice: (typeof CHOICES)[number], on: boolean) => {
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
    <div className="flex flex-col gap-3 p-5 max-md:p-4 max-md:pb-[max(16px,env(safe-area-inset-bottom))]">
      {!mine ? (
        <NoRows load={mine === undefined ? load : null} empty={t("sum.noReader")} />
      ) : (
        <>
          <p className="text-[13px] text-[var(--muted)]">{t("sum.mineLead", { bot: iso(mine.botName) })}</p>
          <List label={t("sum.title")}>
            {CHOICES.map((c) => (
              <li key={c}>
                <SwitchRow title={t(`sum.mine.${c}`)} on={mine[c]} set={(on) => set(c, on)} />
              </li>
            ))}
          </List>
          <p role="status" className="min-h-5 text-xs text-[var(--muted)]">
            {state ? t(`bs.save.${state}`) : ""}
          </p>
        </>
      )}
    </div>
  )
}

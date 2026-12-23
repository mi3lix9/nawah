// "Summaries" for one Bot in one Group: its owner's settings. It needs only the two ids, loads and saves by itself and
// brings its own heading, so whatever page holds a Bot's settings per Group can place it as is.
import { choicesWith, groupSettingOf, READING_MIN_CHOICES, READINGS_PER_DAY_CHOICES, summariesOn } from "@nawah/client"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { useLoad } from "../agents/data.ts"
import { Heading, List, NoRows, Note, PickRow, SwitchRow } from "../bot/settings/parts.tsx"
import { trackSave } from "../bot/settings/save.ts"
import { type GroupPatch, loadGroupSettings, setGroupSetting } from "./data.ts"

export const GroupSummariesBlock = ({ botId, groupId }: { botId: string; groupId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const on = summariesOn(store)
  const load = useLoad(on ? botId : null, loadGroupSettings)
  if (!on) return null
  const s = groupSettingOf(store, botId, groupId)
  // "Saving…", "Saved" and "Not saved" show in Bot settings' header, with a toast that says why.
  const set = (patch: GroupPatch) =>
    void trackSave(botId, setGroupSetting(session, botId, groupId, patch)).catch((e: Error) => toast(e.message))
  const numbers = (choices: ReadonlyArray<number>, current: number, word: "sum.messages" | "sum.perDay") =>
    choicesWith(choices, current).map((n) => ({ value: String(n), label: t(word, { count: n }) }))
  return (
    <section aria-label={t("sum.title")} data-summaries-block="">
      <Heading>{t("sum.title")}</Heading>
      {!s ? (
        <NoRows load={store.summaries.groupSettings[botId] ? null : load} empty={t("sum.notThere")} />
      ) : (
        <div className="flex flex-col gap-3">
          {s.adminOff ? <Note>{t("sum.adminOff")}</Note> : null}
          <List label={t("sum.title")}>
            <li>
              <SwitchRow
                title={t("sum.enable")}
                sub={t("sum.enableHint")}
                on={s.enabled && !s.adminOff}
                disabled={s.adminOff}
                set={(enabled) => set({ enabled })}
              />
            </li>
            <li>
              <PickRow
                title={t("sum.startAfter")}
                value={String(s.minMessages)}
                options={numbers(READING_MIN_CHOICES, s.minMessages, "sum.messages")}
                pick={(n) => set({ minMessages: Number(n) })}
              />
            </li>
            <li>
              <PickRow
                title={t("sum.atMost")}
                value={String(s.perDay)}
                options={numbers(READINGS_PER_DAY_CHOICES, s.perDay, "sum.perDay")}
                pick={(n) => set({ perDay: Number(n) })}
              />
            </li>
            <li>
              <SwitchRow title={t("sum.followUps")} on={s.followUps} set={(followUps) => set({ followUps })} />
            </li>
          </List>
        </div>
      )}
    </section>
  )
}

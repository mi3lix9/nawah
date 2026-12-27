// Group settings › Summaries: what I want of them, and for whoever manages the Bots which one may read the Group.
import {
  can,
  directory,
  groupBotsOf,
  groupSettingOf,
  type GroupView,
  isCapped,
  knownMembers,
  loadGroupBots,
  summariesOn,
  whoOf,
} from "@nawah/client"
import { isBotMember } from "@nawah/contracts"
import { useEffect } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { Empty, Row, RowGroup, Section, useToast } from "../../../ui/index.ts"
import { useLoad } from "../../agents/data.ts"
import { BotAvatar } from "../../shell/avatars.tsx"
import { loadGroupSettings, loadMine, setGroupSetting, setMine } from "../../summaries/data.ts"
import { Lead, Page, Waiting } from "./Page.tsx"
import { useMembersById } from "./PeoplePick.tsx"

/** `dailyStory` joins them with the story itself (specs/bot-summaries/SPEC.md §5). */
const CHOICES = [
  ["topics", "bullets"],
  ["nowLine", "chat"],
] as const

const loadBots = (session: Session, groupId: string) =>
  session.run((call) => loadGroupBots(call, groupId as never)).then(session.update)

export const SummariesPage = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id as string
  const on = summariesOn(store)
  const manages = on && can(view.myPermissions, "ManageBots")
  const { error, retry } = useLoad(on ? groupId : null, loadMine)
  // A capped Group's own list may leave a Bot out.
  useLoad(manages && isCapped(view) ? groupId : null, loadBots)
  const { rows } = useMembersById(
    view,
    [
      ...new Set([
        ...knownMembers(store, groupId).map((m) => m.memberId as string),
        ...(groupBotsOf(store, groupId) ?? []).map((b) => b.botId as string),
      ]),
    ].filter((id) => isBotMember(id as never)),
  )
  const bots = rows.flatMap((m) => (m.kind === "bot" ? [m.b] : []))
  const ids = manages ? bots.map((b) => b.bot.id).join(" ") : ""
  useEffect(() => {
    // A server may keep these to the Bot's owner: then the Bot that reads now is known from `mine` alone.
    for (const id of ids ? ids.split(" ") : []) loadGroupSettings(session, id).catch(() => {})
  }, [session, ids])
  const mine = store.summaries.mine[groupId]
  const fail = (e: Error) => toast(e.message)
  const readers = bots.flatMap(({ bot }) => {
    const s = manages ? groupSettingOf(store, bot.id, groupId) : undefined
    return mine?.botId === bot.id || s?.enabled || s?.adminOff ? [{ bot, allowed: !s?.adminOff }] : []
  })
  const dir = directory(store)
  return (
    <Page title={t("gs.summaries")}>
      {!on ? (
        <Empty icon="bullets" title={t("gs.summariesOff")} />
      ) : mine === undefined ? (
        <Waiting failed={error !== null} title={t("gs.messagesFailed")} retry={retry} />
      ) : (
        <>
          <Lead>{t("gs.summariesLead")}</Lead>
          {mine === null ? (
            readers.length === 0 ? (
              <Empty icon="bullets" title={t("gs.noReader")} text={t("gs.noReaderText")} />
            ) : null
          ) : (
            <Section title={t("gs.forMe")}>
              <RowGroup>
                {CHOICES.map(([c, icon]) => (
                  <Row
                    key={c}
                    icon={icon}
                    label={t(`sum.mine.${c}`)}
                    on={mine[c]}
                    onToggle={(next) => void setMine(session, groupId, { [c]: next }).catch(fail)}
                  />
                ))}
              </RowGroup>
            </Section>
          )}
          {readers.length > 0 ? (
            <Section title={t("gs.forAll")} {...(manages ? { hint: t("gs.mayReadHint") } : {})}>
              <RowGroup>
                {readers.map(({ bot, allowed }) => {
                  const said = {
                    lead: <BotAvatar bot={bot} size={40} />,
                    sub: t("sum.runs", { owner: iso(whoOf(dir, bot.ownerId).name) }),
                  }
                  const name = iso(bot.displayName)
                  return manages ? (
                    <Row
                      key={bot.id}
                      {...said}
                      label={t("gs.mayRead", { bot: name })}
                      on={allowed}
                      onToggle={(next) =>
                        setGroupSetting(session, bot.id, groupId, { adminOff: !next }).then(
                          () => void loadMine(session, groupId).catch(() => {}),
                          fail,
                        )
                      }
                    />
                  ) : (
                    <Row key={bot.id} {...said} label={t("sum.reads", { bot: name })} />
                  )
                })}
              </RowGroup>
            </Section>
          ) : null}
        </>
      )}
    </Page>
  )
}

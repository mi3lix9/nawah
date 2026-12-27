// Group settings › Bots (specs/bot-model/SPEC.md §2): each Bot here, whose computer it runs on and what it may do. An
// admin holds one back or removes it; only its owner allows it more.
import { can, type GroupView, groupBotsOf, limitGroupBot, loadGroupBots, sameId } from "@nawah/client"
import { type GroupBot, RUNTIME_MODES, type RuntimeMode } from "@nawah/contracts"
import { useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { Button, Choice, Empty, Icon, Row, RowGroup, Sheet, useToast } from "../../../ui/index.ts"
import { useLoad } from "../../agents/data.ts"
import { modeWord } from "../../bot/settings/modes.tsx"
import { BotAvatar } from "../../shell/avatars.tsx"
import { AskMember, type Asked, botNeeds, mayRemoveBots, useCanAct } from "../MemberActions.tsx"
import { Lead, Page, Waiting } from "./Page.tsx"
import { useMembersById } from "./PeoplePick.tsx"

const load = (session: Session, groupId: string) =>
  session.run((call) => loadGroupBots(call, groupId as GroupBot["groupId"])).then(session.update)

const NONE = "none"

/** What it runs in here, by who asks; people its owner trusts are named only when they get something of their own. */
const modeLines = ({ modes: { owner, trusted, user } }: GroupBot): ReadonlyArray<string> => [
  t("bs.forMembers", { mode: modeWord(user) }),
  ...(owner === user ? [] : [t(trusted === owner ? "gb.forOwnerTrusted" : "gb.forOwner", { mode: modeWord(owner) })]),
  ...(trusted === owner || trusted === user ? [] : [t("gb.forTrusted", { mode: modeWord(trusted) })]),
]

export const BotsPage = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const { error, retry } = useLoad(groupId, load)
  const may = useCanAct(groupId)
  const [openId, setOpenId] = useState<string | null>(null)
  const [asked, setAsked] = useState<Asked | null>(null)
  const bots = groupBotsOf(store, groupId)
  const open = bots?.find((b) => b.botId === openId)
  // Its role here says whether I may remove it.
  const { loading } = useMembersById(view, open ? [open.botId] : [])
  const add = can(view.myPermissions, "AddBots") ? (
    <Button variant="main" onClick={() => openSheet({ _tag: "AddMembers", groupId, first: "bots" })}>
      <Icon name="plus" size={18} />
      {t("gs.add")}
    </Button>
  ) : null
  const limit = (bot: GroupBot, mode: RuntimeMode | null) =>
    void session.run((call) => limitGroupBot(call, bot, mode)).then(session.update, (e: Error) => toast(e.message))
  return (
    <Page title={t("gs.bots")} end={add}>
      {bots === undefined ? (
        <Waiting failed={error !== null} title={t("gs.botsFailed")} retry={retry} />
      ) : bots.length === 0 ? (
        <Empty icon="bot" title={t("gs.noBots")} text={t("gs.noBotsText")} />
      ) : (
        <>
          <Lead>{t("gs.botsLead")}</Lead>
          <RowGroup>
            {bots.map((bot) => (
              <Row
                key={bot.botId}
                lead={<BotAvatar bot={{ ...bot, id: bot.botId }} size={40} />}
                label={<bdi>{bot.displayName}</bdi>}
                sub={
                  <>
                    <span className="block">
                      {sameId(bot.ownerId, store.me?.person.id)
                        ? t("gb.mine")
                        : t("gb.line", { owner: iso(bot.ownerName) })}
                    </span>
                    {bot.kind === "group" ? <span className="block">{t("gb.only")}</span> : null}
                  </>
                }
                value={bot.limitMode === null ? t("gs.usesNone") : modeWord(bot.limitMode)}
                onClick={() => setOpenId(bot.botId)}
              />
            ))}
          </RowGroup>
        </>
      )}
      <Sheet
        open={open !== undefined}
        onCancel={() => setOpenId(null)}
        label={t("gb.limitOf", { name: open?.displayName ?? "" })}
        title={t("gs.botMay")}
        className="md:max-w-105"
      >
        {open ? (
          <div className="flex flex-col gap-2 px-3 pb-4">
            <p className="m-0 px-1 text-sub text-ink-2">
              <bdi className="font-semibold">{open.displayName}</bdi>
              {modeLines(open).map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </p>
            <Choice
              className="bg-field"
              label={t("gs.botMay")}
              value={open.limitMode ?? NONE}
              options={[
                { value: NONE as string, label: t("gs.usesNone"), sub: t("gs.noLimitSub") },
                ...RUNTIME_MODES.filter((m) => m !== "full-access")
                  .reverse()
                  .map((m) => ({ value: m as string, label: modeWord(m), sub: t(`bs.mode.${m}Hint`) })),
              ]}
              onPick={(v) => {
                setOpenId(null)
                limit(open, v === NONE ? null : (v as RuntimeMode))
              }}
            />
            {may.remove(open.botId) ? (
              <RowGroup className="bg-field">
                <Row
                  icon="userMinus"
                  tone="danger"
                  label={t("gs.removeMember")}
                  onClick={() => {
                    setOpenId(null)
                    setAsked({ what: "remove", id: open.botId, name: open.displayName })
                  }}
                />
              </RowGroup>
            ) : loading ? null : (
              <p className="m-0 px-3 text-meta text-muted">{mayRemoveBots(view) ? t("gs.higher") : botNeeds()}</p>
            )}
          </div>
        ) : null}
      </Sheet>
      <AskMember
        groupId={groupId}
        asked={asked}
        onClose={() => setAsked(null)}
        onDone={() => void load(session, groupId).catch(() => {})}
      />
    </Page>
  )
}

// Group settings → Bots (needs ManageBots, specs/bot-model/SPEC.md §2): each Bot here, whose computer it runs on, what
// it may do and the most the Group allows it. Admins lower or remove; only the computer's owner raises.
import { can, type GroupView, groupBotsOf, limitGroupBot, loadGroupBots, sameId } from "@nawah/client"
import { type GroupBot, RUNTIME_MODES, type RuntimeMode } from "@nawah/contracts"
import { useState } from "react"
import { openNewBot } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { AlertDialog, Button, Icon, useToast } from "../../ui/index.ts"
import { useLoad } from "../agents/data.ts"
import { modeWord } from "../bot/settings/modes.tsx"
import { List, NoRows, Note, PickRow } from "../bot/settings/parts.tsx"
import { BotAvatar } from "../shell/avatars.tsx"
import { reloadGroup } from "./data.ts"

const load = (session: Session, groupId: string) =>
  session.run((call) => loadGroupBots(call, groupId as GroupBot["groupId"])).then(session.update)

const NONE = "none"
const REMOVE = "remove"

/** What it runs in here, by who asks; people its owner trusts are named only when they get something of their own. */
const modeLines = ({ modes: { owner, trusted, user } }: GroupBot): ReadonlyArray<string> => [
  t("bs.forMembers", { mode: modeWord(user) }),
  ...(owner === user ? [] : [t(trusted === owner ? "gb.forOwnerTrusted" : "gb.forOwner", { mode: modeWord(owner) })]),
  ...(trusted === owner || trusted === user ? [] : [t("gb.forTrusted", { mode: modeWord(trusted) })]),
]

export const GroupBotsTab = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const loading = useLoad(groupId, load)
  const [removing, setRemoving] = useState<GroupBot | null>(null)
  const bots = groupBotsOf(store, groupId)
  const failed = (e: Error) => toast(e.message)
  const limit = (bot: GroupBot, mode: RuntimeMode | null) =>
    void session.run((call) => limitGroupBot(call, bot, mode)).then(session.update, failed)
  const remove = (bot: GroupBot) =>
    void session
      .call("groups.removeMember", { groupId, memberId: bot.botId as never })
      .then(() => Promise.all([load(session, groupId), reloadGroup(session, groupId)]))
      .catch(failed)
  return (
    <section aria-label={t("gb.title")} className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 px-1 text-[13px] text-[var(--muted)]">{t("gb.lead")}</p>
        {can(view.myPermissions, "AddBots") && store.myServer.canCreateBots ? (
          <Button
            variant="primary"
            className="max-md:h-11"
            onClick={() => openNewBot(groupId)}
          >
            <Icon name="plus" size={15} />
            {t("gb.add")}
          </Button>
        ) : null}
      </div>
      {bots === undefined || bots.length === 0 ? (
        <NoRows load={bots ? null : loading} empty={t("gb.empty")} />
      ) : (
        <div className="rounded-xl bg-[var(--bg)]">
          <List label={t("gb.title")}>
            {bots.map((bot) => (
              <li key={bot.botId}>
                <PickRow
                  auto
                  title={bot.displayName}
                  label={t("gb.limitOf", { name: bot.displayName })}
                  tag={bot.kind === "group" ? t("gb.only") : null}
                  sub={
                    <>
                      <span className="block">
                        {sameId(bot.ownerId, store.me?.person.id)
                          ? t("gb.mine")
                          : t("gb.line", { owner: iso(bot.ownerName) })}
                      </span>
                      {modeLines(bot).map((line) => (
                        <span key={line} className="block">
                          {line}
                        </span>
                      ))}
                    </>
                  }
                  lead={
                    <BotAvatar
                      bot={{ id: bot.botId, displayName: bot.displayName, photoUpdatedAt: bot.photoUpdatedAt }}
                      size={36}
                    />
                  }
                  value={bot.limitMode ?? NONE}
                  shown={bot.limitMode === null ? t("gb.noLimit") : t("gb.limit", { mode: modeWord(bot.limitMode) })}
                  options={[
                    { value: NONE, label: t("gb.noLimit") },
                    ...RUNTIME_MODES.filter((m) => m !== "full-access")
                      .reverse()
                      .map((m) => ({ value: m as string, label: t("gb.limit", { mode: modeWord(m) }) })),
                    { value: REMOVE, label: t("members.remove"), icon: "trash", danger: true, separated: true },
                  ]}
                  pick={(v) => (v === REMOVE ? setRemoving(bot) : limit(bot, v === NONE ? null : (v as RuntimeMode)))}
                />
              </li>
            ))}
          </List>
        </div>
      )}
      <Note tone="info">{t("gb.note")}</Note>
      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
        title={t("gb.removeAsk", { name: iso(removing?.displayName ?? "") })}
        description={t("gb.removeSure")}
        confirmLabel={t("members.remove")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => removing && remove(removing)}
      />
    </section>
  )
}

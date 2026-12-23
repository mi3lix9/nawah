// Group settings › Members, under its Bots, and › Bots: which Bot reads the Group for summaries and who runs it, for everyone; the
// off switch for whoever manages its Bots; and the way to my own settings.
import { can, directory, groupSettingOf, type GroupView, summariesOn, whoOf } from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import { useEffect } from "react"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Switch, useToast } from "../../ui/index.ts"
import { useLoad } from "../agents/data.ts"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { BotAvatar } from "../shell/avatars.tsx"
import { loadGroupSettings, loadMine, setGroupSetting } from "./data.ts"

export const GroupReader = ({ view, bots }: { view: GroupView; bots: ReadonlyArray<BotWithStatus> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id as string
  const on = summariesOn(store)
  const manages = on && can(view.myPermissions, "ManageBots")
  useLoad(on ? groupId : null, loadMine)
  const ids = manages ? bots.map((b) => b.bot.id).join(" ") : ""
  useEffect(() => {
    // A server may keep these to the Bot's owner: then the Bot that reads now is known from `mine` alone.
    for (const id of ids ? ids.split(" ") : []) loadGroupSettings(session, id).catch(() => {})
  }, [session, ids])
  if (!on) return null
  const mine = store.summaries.mine[groupId] ?? null
  const rows = bots.flatMap(({ bot }) => {
    const s = manages ? groupSettingOf(store, bot.id, groupId) : undefined
    const reads = mine?.botId === bot.id
    return reads || s?.enabled || s?.adminOff ? [{ bot, allowed: !s?.adminOff }] : []
  })
  if (rows.length === 0) return null
  const dir = directory(store)
  return (
    <SettingsGroup title={t("sum.title")} {...(manages ? { hint: t("sum.allowHint") } : {})}>
      {rows.map(({ bot, allowed }) => (
        <SettingsRow
          key={bot.id}
          lead={<BotAvatar bot={bot} size={36} />}
          // In full on two lines: the row's own words are cut to one.
          label={<span className="whitespace-normal">{t("sum.reads", { bot: iso(bot.displayName) })}</span>}
          sub={t("sum.runs", { owner: iso(whoOf(dir, bot.ownerId).name) })}
          trailing={
            manages ? (
              <Switch
                checked={allowed}
                label={t("sum.allow", { bot: iso(bot.displayName) })}
                onCheckedChange={(next) =>
                  setGroupSetting(session, bot.id, groupId, { adminOff: !next }).then(
                    () => void loadMine(session, groupId).catch(() => {}),
                    (e: Error) => toast(e.message),
                  )
                }
              />
            ) : null
          }
        />
      ))}
      {mine ? (
        <SettingsRow
          icon="gear"
          label={t("sum.yours")}
          chevron="always"
          onClick={() => openSheet({ _tag: "MySummaries", groupId })}
        />
      ) : null}
    </SettingsGroup>
  )
}

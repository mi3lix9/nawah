// What the permission pages share: the modes to pick from, why some aren't there, and the warning while members make
// the Bot do things without asking.
import {
  loadPlaces,
  modelOf,
  modesCapped,
  modeThatRuns,
  offeredModes,
  type Opening,
  opensToOthers,
  placesOf,
  type Store,
} from "@nawah/client"
import type { Bot, RuntimeMode } from "@nawah/contracts"
import { useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { AlertDialog } from "../../../ui/index.ts"
import { modeLimitNote, modeNote } from "../../new/BotFields.tsx"
import { SmallButton, Note } from "./parts.tsx"

export const modeWord = (mode: RuntimeMode) => t(`bs.mode.${mode}`)

/** The modes this Bot can run in here, as a menu's options. */
export const modeOptions = (store: Store, bot: Bot) =>
  offeredModes(store, modelOf(store, bot)).map((mode) => ({ value: mode as string, label: modeWord(mode) }))

/** Under a picker: the server's highest mode, and what runs instead of a mode the model doesn't have. */
export const ModeNotes = ({ store, bot }: { store: Store; bot: Bot }) => {
  const limit = modeLimitNote(store, "bs.mode")
  const runs = modeThatRuns(store, bot.runtimeMode, modelOf(store, bot))
  const swapped = !modesCapped(store) && runs !== bot.runtimeMode
  const note = swapped
    ? t("bs.modeLacks", {
        provider: iso(modelOf(store, bot)?.provider ?? ""),
        mode: modeWord(bot.runtimeMode),
        runs: modeWord(runs),
      })
    : modeNote(store, bot.connectorId, bot.runtimeMode, bot.model)
  return (
    <>
      {limit ? <p className="mt-2 px-1 text-xs text-[var(--muted)]">{limit}</p> : null}
      {note ? (
        <div className="mt-2.5">
          <Note>{note}</Note>
        </div>
      ) : null}
    </>
  )
}

/** What members can make it do in a Group (null: wherever they can use it) while their mode is `mode`. */
const openWords = (mode: RuntimeMode, group: string | null) => {
  const what = mode === "auto-accept-edits" ? "edits" : "runs"
  return group === null ? t(`bs.open.${what}All`) : t(`bs.open.${what}`, { group: iso(group) })
}

/** Stays while others make it work without asking, with the way back. */
export const OpenWarning = ({ mode, group, back }: { mode: RuntimeMode; group: string | null; back: () => void }) =>
  mode === "approval-required" ? null : (
    <div className="mt-2.5">
      <Note action={<SmallButton onClick={back}>{t("bs.open.back")}</SmallButton>}>{openWords(mode, group)}</Note>
    </div>
  )

/** What the question says: what others could do from now on, and in which Groups. */
const askWords = (opens: ReadonlyArray<Opening>) => {
  const groups = opens.flatMap((o) => (o.group === null ? [] : [iso(o.group)]))
  const mode = opens.some((o) => o.mode !== "auto-accept-edits") ? "full-access" : "auto-accept-edits"
  if (opens.length === groups.length) return openWords(mode, groups.join(t("bs.open.join")))
  const all = openWords(mode, null)
  return groups.length === 0 ? all : `${all} ${t("bs.open.where", { names: groups.join(t("bs.comma")) })}`
}

/**
 * Every change that may let others make the Bot work without asking goes through `guard`: it runs at once when it
 * doesn't, else after the owner says yes in `dialog`, which names the places.
 */
export const useAskToOpen = (botId: string) => {
  const session = useSession()
  const [asking, setAsking] = useState<{ opens: ReadonlyArray<Opening>; go: () => void } | null>(null)
  const guard = async (change: Parameters<typeof opensToOthers>[2], go: () => void) => {
    // Its Groups decide too; an older server has no settings for them.
    if (placesOf(session.getState().store, botId) === undefined)
      await session.run((call) => loadPlaces(call, botId as Bot["id"])).then(session.update, () => {})
    const { store } = session.getState()
    const bot = store.bots.find((b) => b.bot.id === botId)?.bot
    const opens = bot ? opensToOthers(store, bot, change) : []
    if (opens.length > 0) setAsking({ opens, go })
    else go()
  }
  const dialog = (
    <AlertDialog
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open) setAsking(null)
      }}
      title={t("bs.open.ask")}
      description={asking ? askWords(asking.opens) : ""}
      confirmLabel={t("bs.open.allow")}
      cancelLabel={t("common.cancel")}
      danger
      onConfirm={() => {
        asking?.go()
        setAsking(null)
      }}
    />
  )
  return { guard: (...a: Parameters<typeof guard>) => void guard(...a), dialog }
}

// What the permission pages share: the modes to pick from, why some aren't there, and the warning while members make
// the Bot do things without asking.
import { modelOf, modesCapped, modeThatRuns, offeredModes, type Store } from "@nawah/client"
import type { Bot, RuntimeMode } from "@nawah/contracts"
import { iso, t } from "../../../i18n.ts"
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
export const openWords = (mode: RuntimeMode, group: string | null) => {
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

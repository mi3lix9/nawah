// Where a Bot runs, in words (specs/bot-model/SPEC.md §1): its owner sees the computer and the project, everyone else
// whose computer it is.
import { botHome, directory, sameId, type Store, whoOf } from "@nawah/client"
import type { Bot } from "@nawah/contracts"
import { iso, t } from "../../i18n.ts"

const ownerOf = (store: Store, bot: Bot) => {
  const dir = directory(store)
  return dir.has(bot.ownerId) ? iso(whoOf(dir, bot.ownerId).name) : null
}

/** "ali-laptop · nawah", or "Hussein's computer". */
export const homePlace = (store: Store, bot: Bot): string => {
  if (sameId(bot.ownerId, store.me?.person.id)) {
    const { computer, project } = botHome(store, bot)
    return `${iso(computer ?? t("bs.myComputer"))} · ${project === null ? t("bs.ownFolder") : iso(project)}`
  }
  const owner = ownerOf(store, bot)
  return owner === null ? t("common.ownersComputer") : t("bot.computerOf", { owner })
}

/** "Runs on: ali-laptop · nawah", or "Runs on Hussein's computer". */
export const homeLine = (store: Store, bot: Bot): string =>
  t(sameId(bot.ownerId, store.me?.person.id) ? "runsOn" : "runsOnTheirs", { place: homePlace(store, bot) })

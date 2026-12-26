import { isWorkspace, type Store } from "@nawah/client"
import { t } from "../../i18n.ts"

/** "6 members · 2 Bots" */
export const memberCount = (people: number, bots: number) =>
  [t("group.members", { count: people }), bots > 0 ? t("group.bots", { count: bots }) : null]
    .filter(Boolean)
    .join(" · ")

/** Everyone on a company's server is in its Group already: there, new people are invited. */
export const addWords = (store: Store) => t(isWorkspace(store) ? "gs.invite" : "gs.addPeople")
export const addWord = (store: Store) => t(isWorkspace(store) ? "gs.inviteShort" : "gs.add")

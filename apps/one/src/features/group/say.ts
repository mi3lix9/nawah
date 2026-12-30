import { isHomeGroup, type Store } from "@nawah/client"
import { t } from "../../i18n.ts"

/** "6 members · 2 Bots" */
export const memberCount = (people: number, bots: number) =>
  [t("group.members", { count: people }), bots > 0 ? t("group.bots", { count: bots }) : null]
    .filter(Boolean)
    .join(" · ")

/** Everyone in a company is in its main Group already: there, new people are invited. */
export const addWords = (store: Store, groupId: string) => t(isHomeGroup(store, groupId) ? "gs.invite" : "gs.addPeople")
export const addWord = (store: Store, groupId: string) => t(isHomeGroup(store, groupId) ? "gs.inviteShort" : "gs.add")

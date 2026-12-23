import { defaultAutomationTarget } from "@nawah/client"
import type { Bot } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import type { Session } from "../../session/session.ts"
import { reloadGroup } from "../group/data.ts"

/** Where I talk to a Bot of mine: its Bot Chat, or the default room of a Bot made for one Group. */
export const botPlace = async (session: Session, bot: Bot): Promise<string> => {
  if (bot.kind !== "group") return (await session.call("bots.openChat", { botId: bot.id })).id
  if (bot.homeGroupId && !session.getState().store.groups[bot.homeGroupId]) await reloadGroup(session, bot.homeGroupId)
  const room = defaultAutomationTarget(session.getState().store, bot)
  if (room?._tag !== "conversation") throw new Error(t("bs.placeGone"))
  return room.conversationId
}

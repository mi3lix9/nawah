// A chat's photo by its row in the list.
import { homeRowTitle } from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { Avatar } from "../../ui/index.ts"
import { BotAvatar, GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"

export const ChatAvatar = ({ row, size }: { row: HomeRow; size: number }) => {
  if (row.type === "group") return <GroupAvatar group={row.group} size={size} />
  const bot = row.members.bots[0]
  if (row.conversation.kind === "bot-chat" && bot) return <BotAvatar bot={bot.bot} size={size} />
  const person = row.members.people[0]
  if (person) return <PersonAvatar person={person.person} size={size} />
  const title = homeRowTitle(row)
  return <Avatar name={title} color={colorFor(title)} size={size} />
}

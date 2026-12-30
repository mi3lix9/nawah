import { homeRowTitle } from "@nawah/client"
import type { HomeRow, Room } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { Avatar } from "../../ui/index.ts"
import { RoomGlyph } from "../group/RoomIcon.tsx"
import { BotAvatar, GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"

/** A chat's photo without its story ring: here a ring says there is something new. */
export const ChatPhoto = ({ row, size }: { row: HomeRow; size: number }) => {
  if (row.type === "group") return <GroupAvatar group={row.group} size={size} />
  const bot = row.members.bots[0]
  if (bot) return <BotAvatar bot={bot.bot} size={size} />
  const person = row.members.people[0]
  if (person) return <PersonAvatar person={person.person} size={size} />
  const title = homeRowTitle(row)
  return <Avatar name={title} color={colorFor(title)} size={size} />
}

/** A Room's icon on a round tile. */
export const RoomPhoto = ({ room, size }: { room: Pick<Room, "icon" | "kind">; size: number }) => (
  <span
    className="flex shrink-0 items-center justify-center rounded-pill bg-accent-soft text-ink"
    style={{ width: size, height: size }}
  >
    <RoomGlyph icon={room.icon} kind={room.kind} size={Math.round(size * 0.44)} />
  </span>
)

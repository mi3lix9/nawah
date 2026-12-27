import type { BotAvatar } from "@nawah/contracts"
import { validateAvatar } from "open-bot-avatar"

const checked = new Map<string, boolean>()

/** The server checked it with its own version of the library; what this one can't draw would throw. */
const canDraw = ({ definition }: BotAvatar): boolean => {
  const key = JSON.stringify(definition)
  const known = checked.get(key)
  if (known !== undefined) return known
  const { ok } = validateAvatar(definition)
  checked.set(key, ok)
  return ok
}
export const useCanDraw = (avatar: BotAvatar | null): boolean => avatar !== null && canDraw(avatar)

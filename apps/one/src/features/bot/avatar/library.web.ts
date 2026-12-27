// What draws a Bot's character on the web, in a file of its own: it is big, and working one out takes a phone a third of a
// second. No chat waits for it (./stills.web.ts).
import { renderAvatarSvg, validateAvatar } from "open-bot-avatar"
export { mountAvatar } from "open-bot-avatar/dom"
import type { BotAvatar } from "@nawah/contracts"
import { inkOn } from "./draw.ts"

/** As the address of a picture; null when this version can't draw it. */
export const still = ({ definition, color }: BotAvatar): string | null =>
  validateAvatar(definition).ok
    ? `data:image/svg+xml,${encodeURIComponent(renderAvatarSvg(definition, { color, eyeColor: inkOn(color) }))}`
    : null

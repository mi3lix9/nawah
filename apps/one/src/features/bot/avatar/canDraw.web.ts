import type { BotAvatar } from "@nawah/contracts"
import { useStill } from "./stills.web.ts"

/** Whether its character can be drawn: until that is known, it stands as if it could. */
export const useCanDraw = (avatar: BotAvatar | null): boolean => useStill(avatar) !== null && avatar !== null

// Drawing a Bot's character (open-bot-avatar): what may be drawn, and in which ink its eyes are.
import type { BotAvatar } from "@nawah/contracts"
import { validateAvatar } from "open-bot-avatar"

export interface CharacterProps {
  readonly avatar: BotAvatar
  readonly size: number
  /** null: it stays still, as in a list. */
  readonly state: CharacterState | null
  /** It looks at the pointer. */
  readonly follow: boolean
}
export type CharacterState = "idle" | "working" | "waiting"

const checked = new Map<string, boolean>()

/** The server checked it with its own version of the library; what this one can't draw would throw. */
export const canDraw = ({ definition }: BotAvatar): boolean => {
  const key = JSON.stringify(definition)
  const known = checked.get(key)
  if (known !== undefined) return known
  const { ok } = validateAvatar(definition)
  checked.set(key, ok)
  return ok
}

const lightness = (color: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)) as [number, number, number]
  return r * 0.299 + g * 0.587 + b * 0.114
}

/** Dark eyes, light ones on a dark body. */
export const inkOn = (color: string): string => (lightness(color) < 75 ? "#ffffff" : "#151515")

/** The soft circle behind it: its own color, or a gray that a white one stands out on. */
export const behind = (color: string): string =>
  lightness(color) > 200 ? "#a9b4c2" : `color-mix(in srgb, ${color} 24%, var(--bg))`

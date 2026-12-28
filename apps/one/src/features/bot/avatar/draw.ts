// A Bot's character (open-bot-avatar): how it is asked for, and in which ink its eyes are.
import type { BotAvatar } from "@nawah/contracts"

export interface CharacterProps {
  readonly avatar: BotAvatar
  readonly size: number
  /** null: it stays still, as in a list. */
  readonly state: CharacterState | null
  /** It looks at the pointer. */
  readonly follow: boolean
}
export type CharacterState = "idle" | "working" | "waiting"

const lightness = (color: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)) as [number, number, number]
  return r * 0.299 + g * 0.587 + b * 0.114
}

/** Dark eyes, light ones on a dark body. */
export const inkOn = (color: string): string => (lightness(color) < 75 ? "#ffffff" : "#151515")

/** The soft circle behind it: its own color, or a gray that a white one stands out on. */
export const behind = (color: string): string =>
  lightness(color) > 200 ? "#a9b4c2" : `color-mix(in srgb, ${color} 24%, var(--bg))`

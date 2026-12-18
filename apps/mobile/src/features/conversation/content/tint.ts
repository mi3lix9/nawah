import type { Colors } from "../../../theme.ts"

/** `hex` at `alpha`, for tints drawn from a bubble's ink (the message row and its content). */
export const tint = (hex: string, alpha: number) =>
  /^#[0-9a-f]{6}$/i.test(hex)
    ? `${hex}${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, "0")}`
    : `rgba(127,127,127,${alpha})`

/** True for a dark color (relative luminance under 0.4); unknown formats count as light. */
export const isDark = (hex: string) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return false
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x!, 16) / 255)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.4
}

/**
 * The fill for buttons, bars and checks inside a bubble, and what goes on it: the accent, except on my bubble when it is
 * itself a strong color (dark themes, an accent bubble), where the accent would vanish; then its own ink (Telegram's
 * outgoing colors).
 */
export const fillOn = (c: Colors, mine: boolean) =>
  mine && isDark(c.bubbleMe) ? { fill: c.bubbleMeInk, on: c.bubbleMe } : { fill: c.accent, on: c.accentInk }

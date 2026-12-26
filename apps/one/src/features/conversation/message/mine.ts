import { createContext } from "react"

/** Inside my own bubble (the theme's color, else the accent), fills take the bubble's ink so they always show. */
export const Mine = createContext(false)
export const filled = (mine: boolean) =>
  mine
    ? "bg-[var(--bubble-me-ink,var(--accent-ink))] text-[var(--bubble-me-bg,var(--accent))]"
    : "bg-accent text-accent-ink"

import { createContext } from "react"

/** Whether it stands in my own bubble, whose color is the theme's. */
export const Mine = createContext(false)
/** A solid control in a bubble, and what is on it: seen on every theme's bubbles. */
export const filled = (mine: boolean) =>
  mine ? "bg-bubble-me-fill text-bubble-me-fill-ink" : "bg-accent text-accent-ink"

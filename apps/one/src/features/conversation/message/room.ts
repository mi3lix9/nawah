import { useWindowSize } from "one"
import { createContext, useContext } from "react"

/** How wide the conversation is that a message stands in; null: as wide as the window. */
export const TalkWidth = createContext<number | null>(null)

/** What a bubble can't have of it: the edges, the sender's photo, the buttons beside it and its own padding. */
const AROUND = 120

/** For a place without bubbles: what a message carries may be this wide there. */
export const roomOf = (px: number) => px + AROUND

/** How wide what a message carries may be, here: a Thread's pane is far narrower than the window. */
export const useContentWidth = (most: number) => {
  const { width } = useWindowSize()
  return Math.min(most, (useContext(TalkWidth) ?? width) - AROUND)
}

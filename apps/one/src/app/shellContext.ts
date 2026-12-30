// What a screen may ask the shell. A screen never measures the window or looks for the panes around it.
import { createContext, useContext } from "react"
import type { Tab } from "../features/shell/tabNames.ts"

export interface ShellState {
  /** One pane at a time: a page needs its own Back. */
  readonly single: boolean
  /** The whole chat list is on screen beside the page, not only its strip of photos. */
  readonly listShown: boolean
  /** The list's button, in the page's top bar: closes the list to its strip, or brings it back. */
  readonly toggleList: () => void
  /** The conversation is too narrow for its top bar to spread out. */
  readonly narrow: boolean
  /** A side pane fits beside the list and the conversation, so Members can stay open. */
  readonly canDock: boolean
  /** The side pane's width, for what stands beside it. */
  readonly sideWidth: number
  /** A workspace on a wide screen has a conversation open: switching tabs changes only the list beside it. */
  readonly stays: boolean
  /** Shows that tab's list beside the open conversation; false where the tab opens its own page instead. */
  readonly showTab: (tab: Tab) => boolean
}

export const ShellContext = createContext<ShellState>({
  single: true,
  listShown: false,
  toggleList: () => {},
  narrow: true,
  canDock: false,
  sideWidth: 0,
  stays: false,
  showTab: () => false,
})

export const useShell = () => useContext(ShellContext)

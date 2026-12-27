// Opening and closing the search. It is not in the address: what is open stays open under it, with its place and its
// unsent text, and closing it leads back there.
import { getUi, setUi } from "../../app/ui.ts"
import { focused } from "../../ui/behind"
import { addSearch } from "./find.ts"

/** What had the keyboard when the search was opened from elsewhere: closing gives it back. */
let back: { focus?: () => void; isConnected?: boolean } | null = null
export const openFind = () => {
  if (getUi().find === null) back = focused() as typeof back
  setUi((u) => ({ picking: null, find: u.find ?? { query: "", kind: null } }))
}
export const closeFind = () => {
  const to = back
  back = null
  setUi({ find: null })
  // Once the page it stands in is on screen again.
  if (to) setTimeout(() => to.isConnected !== false && to.focus?.(), 60)
}
export const setFind = (query: string) => setUi((u) => ({ find: { kind: u.find?.kind ?? null, query } }))
/** Something found was opened: these words are worth keeping. */
export const foundIt = () => {
  const { find, lastSearches } = getUi()
  back = null
  setUi({ find: null, lastSearches: addSearch(lastSearches, find?.query ?? "") })
}

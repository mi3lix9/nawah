// Opening and closing the search. It is not in the address: what is open stays open under it, with its place and its
// unsent text, and closing it leads back there.
import { getUi, setUi } from "../../app/ui.ts"
import { addSearch } from "./find.ts"

export const openFind = () => setUi((u) => ({ picking: null, find: u.find ?? { query: "", kind: null } }))
export const closeFind = () => setUi({ find: null })
export const setFind = (query: string) => setUi((u) => ({ find: { kind: u.find?.kind ?? null, query } }))
/** Something found was opened: these words are worth keeping. */
export const foundIt = () => {
  const { find, lastSearches } = getUi()
  setUi({ find: null, lastSearches: addSearch(lastSearches, find?.query ?? "") })
}

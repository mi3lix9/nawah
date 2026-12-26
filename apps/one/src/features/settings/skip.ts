// Going between the Settings list and the page beside it without passing every control: the search from a page, and the
// page from the list.
import { createRef } from "react"
import { goToSettings } from "../../app/nav.ts"

type Focusable = { focus?: (o?: { preventScroll: boolean }) => void }

/** The open page's first element, and the list's search field. */
export const pageTop = createRef<Focusable>()
export const searchField = createRef<Focusable>()

export const skipToPage = () => pageTop.current?.focus?.({ preventScroll: true })

/** From a page with one pane: the list, with the search ready to type in. */
export const findSetting = () => {
  goToSettings()
  // After the shell has moved the focus to the list it uncovers.
  setTimeout(() => searchField.current?.focus?.({ preventScroll: true }), 350)
}

/** Closed menus stay in the page, undrawn. */
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], dialog[open]'

/** Escape, unless something on top takes it first: an open menu or sheet, a field that cancels what it is doing. */
export const bindBack = (back: () => void) => {
  let covered = false
  const before = (e: KeyboardEvent) => {
    if (e.key === "Escape") covered = [...document.querySelectorAll(OVERLAY)].some((x) => x.checkVisibility())
  }
  const after = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || covered || e.isComposing) return
    // Escape in a text field with nothing to cancel leaves the field; the next one goes back.
    const field = e.target instanceof HTMLElement && e.target.closest<HTMLElement>("input, textarea, [contenteditable]")
    if (field) field.blur()
    else back()
  }
  addEventListener("keydown", before, true)
  addEventListener("keydown", after)
  return () => {
    removeEventListener("keydown", before, true)
    removeEventListener("keydown", after)
  }
}

/** The browser's Back and Forward. `drawn`: it already showed the change itself (Safari's swipe). */
export const bindHistory = (moved: (drawn: boolean) => void) => {
  const on = (e: PopStateEvent) => moved(e.hasUAVisualTransition === true)
  // Before the router's own listener.
  addEventListener("popstate", on, true)
  return () => removeEventListener("popstate", on, true)
}

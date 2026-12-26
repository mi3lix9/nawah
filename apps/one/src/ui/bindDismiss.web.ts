/** Escape, unless what has the focus uses it: a field that clears its text, an unfinished word in Arabic or Japanese. */
export const bindDismiss = (dismiss: () => boolean) => {
  const key = (e: KeyboardEvent) =>
    e.key === "Escape" && !e.defaultPrevented && !e.isComposing && dismiss() && e.preventDefault()
  addEventListener("keydown", key)
  return () => removeEventListener("keydown", key)
}

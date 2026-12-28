// Somebody picked whom to write to and writes at once, while the chat still opens: what they type goes into the message.

/** Longer than a slow server and the slide together; then the keys are the page's again. */
const MOST = 10_000

/** Takes the keys from now until a field has the focus, or until the function it gives is called. `add` gets each letter,
 *  and "" for the last one taken back. */
export const typeAhead = (add: (text: string) => void) => {
  const from = document.activeElement
  const inField = () => {
    const on = document.activeElement
    // The field of the sheet that closes has it still.
    return on !== from && on instanceof HTMLElement && on.matches("input, textarea, [contenteditable]")
  }
  const onKey = (e: KeyboardEvent) => {
    if (inField() || e.key === "Escape" || e.key === "Tab") return stop()
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
    // The Enter that picked them, held a moment too long, and one that would press what has the focus.
    const letter = e.key.length === 1
    if (!letter && e.key !== "Backspace" && e.key !== "Enter") return
    e.preventDefault()
    e.stopPropagation()
    if (letter) add(e.key)
    else if (e.key === "Backspace") add("")
  }
  const stop = () => {
    clearTimeout(timer)
    removeEventListener("keydown", onKey, true)
    removeEventListener("focusin", onFocus)
    removeEventListener("pointerdown", stop, true)
  }
  const onFocus = () => inField() && stop()
  const timer = setTimeout(stop, MOST)
  addEventListener("keydown", onKey, true)
  addEventListener("focusin", onFocus)
  addEventListener("pointerdown", stop, true)
  return stop
}

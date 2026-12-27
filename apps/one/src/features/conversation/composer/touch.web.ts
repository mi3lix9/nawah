/** The keyboard is on the screen: there is no Shift+Enter, so Return is a new line and the round button sends. */
export const touchKeyboard = () => matchMedia("(hover: none) and (pointer: coarse)").matches
/** Something else is being typed in, or stands over the page. */
export const busyElsewhere = () =>
  document.activeElement?.closest("input, textarea, [contenteditable], [data-surface]") != null ||
  document.querySelector("[data-surface]") !== null
/** Nothing has the keyboard: what had it was taken away. */
export const focusLost = () => document.activeElement === null || document.activeElement === document.body
/** The keyboard has gone from the composer to something else on the page. */
export const leftComposer = () => !focusLost() && document.activeElement?.closest("[data-composer]") == null

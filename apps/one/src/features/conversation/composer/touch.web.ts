/** The keyboard is on the screen: there is no Shift+Enter, so Return is a new line and the round button sends. */
export const touchKeyboard = () => matchMedia("(hover: none) and (pointer: coarse)").matches
/** Something else is being typed in, or stands over the page. */
export const busyElsewhere = () =>
  document.activeElement?.closest("input, textarea, [contenteditable], [data-surface]") != null ||
  document.querySelector("[data-surface]") !== null

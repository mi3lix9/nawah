/** The keyboard is on the screen: there is no Shift+Enter, so Return is a new line and the round button sends. */
export const touchKeyboard = () => matchMedia("(hover: none) and (pointer: coarse)").matches

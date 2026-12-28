/** Return on a phone's keyboard is a new line; the round button sends. */
export const touchKeyboard = () => true
/** Something else is being typed in, or stands over the page. */
export const busyElsewhere = () => true
/** Nothing has the keyboard: what had it was taken away. */
export const focusLost = () => false
export const writing = () => false
/** The keyboard has gone from the composer to something else on the page. */
export const leftComposer = () => false

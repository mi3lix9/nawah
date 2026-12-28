/** Return on a phone's keyboard is a new line; the round button sends. */
export const touchKeyboard = () => true
/** Something else is being typed in, or stands over the page. */
export const busyElsewhere = () => true
/** Nothing has the keyboard: what had it was taken away. */
export const focusLost = () => false
export const writing = () => false

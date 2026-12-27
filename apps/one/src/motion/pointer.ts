/** Native has fingers and pens: no text to select with a mouse. (Web: pointer.web.ts.) */
export const byMouse = () => false

/** When the gesture event being handled happened, in ms. One doesn't say on Android (`durationMs` is missing there), so it
 *  is when the app hears of it. */
export const eventTime = () => Date.now()

/** Native has fingers and pens: no text to select with a mouse. (Web: pointer.web.ts.) */
export const byMouse = () => false

/** When a gesture event happened, in ms since its press: Android hands a busy app several at once, long after. */
export const eventTime = (e: { readonly durationMs: number }) => e.durationMs

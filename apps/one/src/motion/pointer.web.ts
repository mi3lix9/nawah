// One calls a mouse and a pen both "pointer". On the window's capture, so it knows before any gesture hears the press.
let kind = ""
if (typeof window !== "undefined") window.addEventListener("pointerdown", (e) => (kind = e.pointerType), true)

/** The press under way is a mouse's. */
export const byMouse = () => kind === "mouse"

/** When the gesture event being handled happened, in ms: a busy page hears several at once, long after. */
export const eventTime = () => window.event?.timeStamp ?? performance.now()
/** `eventTime` is right: a finger is as fast as it says. */
export const LATE = 1

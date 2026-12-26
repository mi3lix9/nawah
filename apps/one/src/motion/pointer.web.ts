// One calls a mouse and a pen both "pointer". On the window's capture, so it knows before any gesture hears the press.
let kind = ""
if (typeof window !== "undefined") window.addEventListener("pointerdown", (e) => (kind = e.pointerType), true)

/** The press under way is a mouse's. */
export const byMouse = () => kind === "mouse"

// The panel with every emoji there is, when somebody opens it.
import { later } from "../../app/later.tsx"

export const EmojiPanel = later(() => import("./EmojiPanel.tsx").then((m) => m.EmojiPanel))

// Mounted once beside the sheets (app/Shell.tsx): the viewer, open while `ui.catchUp` says so.
import { later } from "../../app/later.tsx"
import { useUi } from "../../app/ui.ts"
import { useOnce } from "../stories/StoryHost.tsx"

const CatchUpViewer = later(() => import("./CatchUpViewer.tsx").then((m) => m.CatchUpViewer))

export const CatchUpHost = () => (useOnce(useUi((u) => u.catchUp !== null)) ? <CatchUpViewer /> : null)

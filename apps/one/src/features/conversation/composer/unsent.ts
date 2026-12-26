// Keeps my unsent text and messages on this device as they change (./unsentText.ts).
import { getUi, setUi, subscribeUi } from "../../../app/ui.ts"
import { readPref, writePref } from "../../../session/storage.ts"
import { keptFiles } from "./keptFiles" // no extension: the platform file wins
import { makeUnsent, type Unsent } from "./unsentText.ts"

const PARTS = ["drafts", "stickerPicks", "replyingTo", "linkDismissed", "internalNote", "pending"] as const

const unsent = makeUnsent({ read: readPref, write: writePref, get: getUi, set: setUi, files: keptFiles })

/** Typing changes the text many times a second; the disk hears of it a few times. */
const SAVE_MS = 300
let timer: ReturnType<typeof setTimeout> | null = null
let last: Unsent = getUi()

const now = () => {
  if (timer !== null) clearTimeout(timer)
  timer = null
  unsent.save()
}
subscribeUi(() => {
  const ui = getUi()
  if (PARTS.every((k) => ui[k] === last[k])) return
  // A message sent is kept before anything else can happen to it.
  const sent = ui.pending !== last.pending
  last = ui
  if (sent) return now()
  timer ??= setTimeout(now, SAVE_MS)
})
if (process.env.ONE_PLATFORM === "web") globalThis.addEventListener?.("pagehide", () => timer !== null && now())

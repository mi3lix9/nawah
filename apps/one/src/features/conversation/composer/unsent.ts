// Keeps my unsent text and messages on this device as they change (./unsentText.ts).
import { getUi, setUi, subscribeUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { prefKeys, readPref, writePref } from "../../../session/storage.ts"
import { toasts } from "../../../ui/toasts.ts"
import { release } from "../attach/release" // no extension: the platform file wins
import { keptFiles } from "./keptFiles" // no extension: the platform file wins
import { makeUnsent, type Unsent } from "./unsentText.ts"

const PARTS = ["drafts", "stickerPicks", "replyingTo", "linkDismissed", "internalNote", "pending"] as const

const unsent = makeUnsent({
  read: readPref,
  write: writePref,
  keys: prefKeys,
  get: getUi,
  set: setUi,
  files: keptFiles,
  release,
  full: () => void toasts.show(t("unsent.full")),
})
/** Once the files kept on this device have their addresses. */
export const filesOpened = unsent.opened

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
if (process.env.ONE_PLATFORM === "web" && globalThis.addEventListener) {
  globalThis.addEventListener("pagehide", () => timer !== null && now())
  // Another tab wrote, or signed out.
  globalThis.addEventListener("storage", (e) => {
    const key = (e as unknown as { readonly key: string | null }).key
    if (key === null || key === "nawah.left" || key.startsWith("nawah.unsent.")) unsent.heard()
  })
}

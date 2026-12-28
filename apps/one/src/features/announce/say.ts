// The one place that speaks to a screen reader. Several at once are put together, and one waits for the other.
import { t } from "../../i18n.ts"
import { speak } from "./speak" // no extension: the platform file wins
import type { Kind } from "./heard.ts"

/** Together: what comes this close. */
const GATHER = 700
/** So that one is heard to its end before the next. */
const PAUSE = 2500

interface Said {
  readonly id: string
  readonly kind: Kind
  /** Asked for when it is said: an Approval's own words come a moment after its message. */
  readonly words: () => string
}
let waiting: Array<Said> = []
let timer: ReturnType<typeof setTimeout> | null = null
let spokenAt = 0

export const together = (all: ReadonlyArray<Said>): string => {
  const messages = all.filter((x) => x.kind === "message")
  return [
    ...(messages.length > 1 ? [t("say.several", { count: messages.length })] : messages.map((x) => x.words())),
    ...all.filter((x) => x.kind === "alone").map((x) => x.words()),
  ].join(". ")
}

const flush = () => {
  timer = null
  const all = waiting
  waiting = []
  if (all.length === 0) return
  spokenAt = Date.now()
  speak(together(all))
}

/** The same message shows in a Room and in its Thread beside it: it is said once. */
export const say = (it: Said) => {
  if (waiting.some((x) => x.id === it.id)) return
  waiting.push(it)
  timer ??= setTimeout(flush, Math.max(GATHER, spokenAt + PAUSE - Date.now()))
}
/** That chat is no longer on screen, or its account is gone. */
export const hush = (ids: ReadonlySet<string>) => {
  waiting = waiting.filter((x) => !ids.has(x.id))
}

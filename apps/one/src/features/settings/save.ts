// Settings save as they are changed: the page's header says "Saved" for a moment, and a row that didn't save says so
// under itself, with Try again; a notice says it when the page is no longer open.
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { t } from "../../i18n.ts"
import { toasts } from "../../ui/toasts.ts"

/** How long "Saved" stays. */
const SHOWN = 2500

let shown = false
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
const show = (on: boolean) => {
  shown = on
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

/** Says "Saved" in the open page's header. */
export const markSaved = () => {
  clearTimeout(timer)
  timer = setTimeout(() => show(false), SHOWN)
  show(true)
}
export const useSavedMark = () =>
  useSyncExternalStore(
    subscribe,
    () => shown,
    () => shown,
  )

/** Saving one row at a time. `row(key)`: what its `Row` shows when it didn't save. */
export const useSaves = () => {
  const [failed, setFailed] = useState<
    Readonly<Record<string, { readonly again: () => void; readonly why: string | null }>>
  >({})
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const turns = useRef<Record<string, number>>({})
  /** `f` may answer false: something newer carries the change. */
  const save = (key: string, f: () => Promise<unknown>): Promise<void> => {
    const turn = (turns.current[key] = (turns.current[key] ?? 0) + 1)
    setFailed(({ [key]: _, ...rest }) => rest)
    return f().then(
      (done) => {
        if (done !== false) markSaved()
      },
      (e: { _tag?: string; message?: string }) => {
        // Words against the server's rules need a change: the same ones again would fail again.
        const why = e?._tag === "AgainstRules" ? (e.message ?? null) : null
        // Trying again what something newer replaced would undo it.
        if (turns.current[key] !== turn) return
        if (live.current) setFailed((x) => ({ ...x, [key]: { again: () => void save(key, f), why } }))
        // The row it would say it under is gone.
        else toasts.show(t("set.leftNotSaved"))
      },
    )
  }
  const row = (key: string) => {
    const no = failed[key]
    return !no ? {} : no.why !== null ? { error: no.why } : { error: t("set.notSaved"), onRetry: no.again }
  }
  return { save, row }
}

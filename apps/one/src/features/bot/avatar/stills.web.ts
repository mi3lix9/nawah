// The Bots' characters as pictures, each worked out once, one at a time and only when the page has nothing else to do.
import type { BotAvatar } from "@nawah/contracts"
import { useEffect, useSyncExternalStore } from "react"

export const library = () => import("./library.web.ts")

/** An avatar's key → its picture; null: it can't be drawn. */
const stills = new Map<string, string | null>()
const waiting = new Map<string, BotAvatar>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

const whenIdle = () =>
  new Promise<void>((free) =>
    typeof requestIdleCallback === "function"
      ? requestIdleCallback(() => free(), { timeout: 2000 })
      : setTimeout(free, 200),
  )

let working = false
const work = async () => {
  if (working) return
  working = true
  try {
    await whenIdle()
    const { still } = await library()
    for (const [key, avatar] of waiting) {
      await whenIdle()
      stills.set(key, still(avatar))
      waiting.delete(key)
      listeners.forEach((l) => l())
    }
  } catch {
    // The file didn't come (offline): the next one that is drawn asks again.
  } finally {
    working = false
  }
  if (waiting.size > 0 && stills.size > 0) void work()
}

/** Its picture; undefined until there is one, null when it can't be drawn. `avatar` null: none is asked for. */
export const useStill = (avatar: BotAvatar | null): string | null | undefined => {
  const key = avatar && `${avatar.color}${JSON.stringify(avatar.definition)}`
  const url = useSyncExternalStore(subscribe, () => (key === null ? undefined : stills.get(key)))
  useEffect(() => {
    if (avatar === null || key === null || stills.has(key)) return
    waiting.set(key, avatar)
    void work()
  }, [key])
  return url
}

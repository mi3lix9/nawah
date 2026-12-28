// Whether an Approval is being pressed. It still counts just after the finger is up: the click comes then.

const soon = (f: () => void) => {
  const timer = setTimeout(f, 80)
  return () => clearTimeout(timer)
}

export const makePress = (later: typeof soon = soon) => {
  const listeners = new Set<() => void>()
  let held = false
  let ending: (() => void) | null = null
  const set = (next: boolean) => {
    if (held === next) return
    held = next
    listeners.forEach((l) => l())
  }
  return {
    held: () => held,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    down: () => {
      ending?.()
      ending = null
      set(true)
    },
    up: () => {
      if (!held) return
      ending?.()
      ending = later(() => {
        ending = null
        set(false)
      })
    },
  }
}

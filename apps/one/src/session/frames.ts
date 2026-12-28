// Tells the screen of changes: at once, or with the next frame, when many arrive between two of them.

/** Runs `f` with the next frame, or soon after when none is drawn (a page in the background, a test without a screen). */
const nextFrame = (f: () => void): (() => void) => {
  let done = false
  const go = () => {
    if (done) return
    stop()
    f()
  }
  const frame = globalThis.requestAnimationFrame?.(go)
  const timer = setTimeout(go, 100)
  const stop = () => {
    done = true
    if (frame !== undefined) cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
  return stop
}

export const oncePerFrame = (tell: () => void, frame: typeof nextFrame = nextFrame) => {
  let waiting: (() => void) | null = null
  const stop = () => {
    waiting?.()
    waiting = null
  }
  return {
    soon: () => {
      waiting ??= frame(() => {
        waiting = null
        tell()
      })
    },
    /** Also says what was waiting. */
    now: () => {
      stop()
      tell()
    },
    stop,
  }
}

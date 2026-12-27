// The microphone as one recording at a time. A release can land before the async start resolves (a quick tap, or the
// permission prompt taking the pointer): `end` waits for the start and then stops. A new one waits for the last to stop,
// and ends one still going: whoever made that gets what it holds. So the mic is never left on with nothing on screen.
export interface Take<V> {
  /** False when it isn't allowed or failed. */
  readonly started: Promise<boolean>
  /** Stops it once it has started; null unless `keep`, or when it is over already. */
  readonly end: (keep: boolean) => Promise<V | null>
}

export const voiceRecorder = <V>(io: {
  readonly start: () => Promise<boolean>
  readonly stop: (keep: boolean) => Promise<V | null>
}) => {
  let tail: Promise<unknown> = Promise.resolve()
  let current: (() => void) | null = null
  return {
    /** Starts recording. `taken`: another one started and ended this one. */
    begin: (taken: (kept: Promise<V | null>) => void): Take<V> => {
      current?.()
      const started = tail.then(io.start).catch(() => false)
      tail = started
      let over = false
      const end = (keep: boolean): Promise<V | null> => {
        if (over) return Promise.resolve(null)
        over = true
        if (current === yields) current = null
        const kept = started.then((ok) => (ok ? io.stop(keep) : null)).catch(() => null)
        tail = kept
        return kept
      }
      const yields = () => taken(end(true))
      current = yields
      void started.then((ok) => {
        if (!ok && current === yields) current = null
      })
      return { started, end }
    },
  }
}

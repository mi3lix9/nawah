// The microphone as one press at a time. A release can land before the async start resolves (a quick tap, or the
// permission prompt taking the pointer): `end` waits for the start and then stops, and a new `begin` waits for the
// last press to stop, so the mic is never left recording with nothing on screen.
export const voiceRecorder = <V>(io: {
  readonly start: () => Promise<boolean>
  readonly stop: (send: boolean) => Promise<V | null>
}) => {
  let tail: Promise<unknown> = Promise.resolve()
  let starting: Promise<boolean> | null = null
  return {
    /** Starts recording; false when it isn't allowed or failed. */
    begin: () => {
      const p = tail.then(io.start).catch(() => false)
      starting = tail = p
      return p
    },
    /** Stops the press in progress (discarding it unless `send`), once it has started. */
    end: (send: boolean): Promise<V | null> => {
      const p = starting
      if (!p) return Promise.resolve(null)
      starting = null
      const r = p.then((ok) => (ok ? io.stop(send) : null)).catch(() => null)
      tail = r
      return r
    },
  }
}

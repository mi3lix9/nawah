// Whether the person of the last visit is still signed in. Three answers, and the third is not "no": a server that
// can't be reached says nothing about them, so they never see the signed-out welcome because of it.
export interface Restore<P> {
  /** The person, null when their session is over (or there is none); rejects when the server didn't answer. */
  readonly ask: () => Promise<P | null>
  readonly found: (person: P) => void
  readonly none: () => void
  readonly unreachable: () => void
  /** How long to wait for an answer before saying so. The answer still counts when it comes later. */
  readonly patience: number
  /** How long until the next try. */
  readonly pause: number
}

/** Asks until the server answers. `again` tries at once; `stop` ends it. */
export const restoreAccount = <P>(o: Restore<P>) => {
  let open = true
  let turn = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    open = false
    clearTimeout(timer)
  }
  const again = () => {
    if (!open) return
    clearTimeout(timer)
    const mine = ++turn
    const failed = () => {
      if (!open || mine !== turn) return
      o.unreachable()
      clearTimeout(timer)
      timer = setTimeout(again, o.pause)
    }
    timer = setTimeout(failed, o.patience)
    o.ask().then((person) => {
      if (!open) return
      stop()
      if (person === null) o.none()
      else o.found(person)
    }, failed)
  }
  again()
  return { again, stop }
}

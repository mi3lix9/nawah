// Saving something a small change at a time, when the server takes it whole: the changes go one after another, each made
// on what the server answered last, so two quick ones never undo each other.
export interface Kept<S> {
  /** What the screen shows. */
  readonly get: () => S
  readonly show: (s: S) => void
  /** The server's answer is the new state. */
  readonly send: (next: S, was: S) => Promise<S>
  /** The state from the server: after a refusal, and on `refresh`. */
  readonly read: () => Promise<S>
}

export interface Edits<S> {
  /** Shows at once. Resolves once it was sent: null, or why it was refused. */
  readonly change: (edit: (s: S) => S) => Promise<Error | null>
  /** Reads it again; an answer that a change has overtaken is dropped. */
  readonly refresh: () => Promise<void>
}

export const editsOf = <S>({ get, show, send, read }: Kept<S>): Edits<S> => {
  let settled: S | undefined
  let queue: ReadonlyArray<{ readonly edit: (s: S) => S; readonly done: (e: Error | null) => void }> = []
  /** Moves when a change is made and when it is answered. */
  let turn = 0
  const draw = () => show(queue.reduce((s, x) => x.edit(s), settled as S))
  const run = async () => {
    for (let next = queue[0]; next; next = queue[0]) {
      let error: Error | null = null
      try {
        settled = await send(next.edit(settled as S), settled as S)
      } catch (e) {
        error = e as Error
        settled = await read().catch(() => settled)
      }
      turn++
      queue = queue.slice(1)
      draw()
      next.done(error)
    }
  }
  return {
    change: (edit) =>
      new Promise((done) => {
        turn++
        const idle = queue.length === 0
        if (idle) settled = get()
        queue = [...queue, { edit, done }]
        draw()
        if (idle) void run()
      }),
    refresh: async () => {
      const at = turn
      const s = await read()
      if (at === turn) show(s)
    },
  }
}

/** One `Edits` for each thing (a Room, a role), kept with the session. */
export const editsBy = <O extends object, S>(make: (owner: O, key: string) => Kept<S>) => {
  const all = new WeakMap<O, Map<string, Edits<S>>>()
  return (owner: O, key: string): Edits<S> => {
    if (!all.has(owner)) all.set(owner, new Map())
    const mine = all.get(owner)!
    if (!mine.has(key)) mine.set(key, editsOf(make(owner, key)))
    return mine.get(key)!
  }
}

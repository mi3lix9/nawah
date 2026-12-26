// The fake server's connection, for demos and tests: gone, slow, or refusing what is sent. From the console:
// `nawahFake.net.set({ offline: true })`, `{ slow: 2000 }` (ms for each send, and for each file), `{ refuse: "No" }`.
export interface FakeNetState {
  readonly offline: boolean
  readonly slow: number
  /** Why messages are refused; null takes them. */
  readonly refuse: string | null
}

export class FakeNet {
  state: FakeNetState = { offline: false, slow: 0, refuse: null }
  private readonly listeners = new Set<(s: FakeNetState) => void>()
  set(next: Partial<FakeNetState>) {
    const was = this.state
    this.state = { ...was, ...next }
    if (was.offline !== this.state.offline) for (const f of this.listeners) f(this.state)
  }
  listen(f: (s: FakeNetState) => void) {
    this.listeners.add(f)
    return () => void this.listeners.delete(f)
  }
}

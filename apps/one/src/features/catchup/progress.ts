// How far Catch up is, and what each button does to it. Pure: the viewer only draws it and sends the marks.

/** Whether a page's messages are here. */
export type PageState = "loading" | "ready" | "failed" | "gone"

export interface Progress {
  /** The page that shows; past the last one it is the end. */
  readonly at: number
  /** Conversations left unread, by id: the end says how many. */
  readonly kept: ReadonlySet<string>
}
export const START: Progress = { at: 0, kept: new Set() }

export const withKept = (p: Progress, id: string, on: boolean): Progress => {
  const kept = new Set(p.kept)
  if (on) kept.add(id)
  else kept.delete(id)
  return { ...p, kept }
}

/** Keep unread: on to the next one, and this one stays as it is. */
export const keepUnread = (p: Progress, id: string): Progress => ({ ...withKept(p, id, true), at: p.at + 1 })

/** Next: on to the next one. `marks`: this one is read now. What never showed isn't; what is gone can't be unread. */
export const goOn = (
  p: Progress,
  id: string,
  state: PageState,
): { readonly to: Progress; readonly marks: boolean } => ({
  to: { ...withKept(p, id, state === "loading" || state === "failed"), at: p.at + 1 },
  marks: state === "ready",
})

/** A reply from page `at` arrived, which reads that one. I may be further on already. */
export const replied = (p: Progress, id: string, at: number): Progress => ({
  ...withKept(p, id, false),
  at: p.at === at ? at + 1 : p.at,
})

/** Back changes nothing but the page. */
export const goBack = (p: Progress): Progress => ({ ...p, at: Math.max(0, p.at - 1) })

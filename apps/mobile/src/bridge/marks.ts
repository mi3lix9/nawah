/** Delivered marks for one `conversations.markDelivered` call: one per conversation, its highest seq. */
export const mergeMarks = <M extends { readonly conversationId: string; readonly seq: number }>(
  marks: ReadonlyArray<M>,
): ReadonlyArray<M> => {
  const top = new Map<string, M>()
  for (const m of marks) if ((top.get(m.conversationId)?.seq ?? -1) < m.seq) top.set(m.conversationId, m)
  return [...top.values()]
}

/** `xs` in parts of at most `n` (`markDelivered` takes 100 marks a call). */
export const chunks = <A>(xs: ReadonlyArray<A>, n: number): ReadonlyArray<ReadonlyArray<A>> =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))

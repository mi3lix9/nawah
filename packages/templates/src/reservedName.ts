/** Letters that look like the ones in "nawah" and that Unicode doesn't fold to them. */
const LOOK_ALIKES = new Map(
  Object.entries({ a: "аαɑ@4", n: "ոηп", w: "ԝѡωш", h: "һհн" }).flatMap(([letter, others]) =>
    Array.from(others, (other) => [other, letter] as const),
  ),
)

/** Whether a name starts as Nawah's own, in Latin or Arabic letters or in ones that look like them. */
export const isReservedName = (name: string): boolean => {
  const plain = Array.from(name.slice(0, 200).normalize("NFKD").toLowerCase(), (c) => LOOK_ALIKES.get(c) ?? c)
    .join("")
    .replaceAll(/[^\p{L}]/gu, "")
    .replaceAll("vv", "w")
  return plain.startsWith("nawah") || plain.startsWith("نواة") || plain.startsWith("نواه")
}

/** For a screen reader, after a visible name: what the picture beside it means. The name itself stays the visible one, so
 *  asking for it by voice works (WCAG 2.5.3). */
export const Said = ({ words }: { words: ReadonlyArray<string | null | false> }) => {
  const all = words.filter(Boolean)
  return all.length === 0 ? null : <span className="sr-only">{`, ${all.join(", ")}`}</span>
}

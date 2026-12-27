// A message sent goes from where it was written to where it stands. The composer says where its text was as it sends; the
// bubble, once it is drawn, starts from there (../message/useArrival.ts).
import { type Box, boxOf } from "../../../motion/index.ts"

let from: { readonly place: string; readonly box: Box; readonly at: number } | null = null
/** Drawn later than this, it was not waiting for this press. */
const SOON = 600

export const launch = (place: string, el: unknown) => {
  const box = el ? boxOf(el as never) : null
  from = box && { place, box, at: Date.now() }
}

/** Where the message of `place` that is being drawn comes from; once. */
export const landing = (place: string): Box | null => {
  const f = from
  if (!f || f.place !== place || Date.now() - f.at > SOON) return null
  from = null
  return f.box
}

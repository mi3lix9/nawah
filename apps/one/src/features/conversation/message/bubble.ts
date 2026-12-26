import { cn } from "../../../ui/index.ts"

/** A bubble: round, with small corners where it meets the one before and the one after on its own side. The page's
 *  direction says which side that is, not the text's: the text has a direction of its own inside. */
export const bubbleClass = (mine: boolean, first: boolean, last: boolean) =>
  cn(
    "talk-bubble relative flex max-w-full min-w-0 flex-col rounded-bubble px-3.25 pt-2 pb-1.75 text-body wrap-anywhere",
    mine ? "bubble-me" : "bg-bubble text-bubble-ink",
    mine
      ? cn(!first && "rounded-se-tight", !last && "rounded-ee-tight")
      : cn(!first && "rounded-ss-tight", !last && "rounded-es-tight"),
  )

/** The first letter with a direction says which way a text runs. */
export const runsRtl = (text: string) => {
  const first = /[A-Za-z\u00C0-\u024F\u0370-\u04FF\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.exec(text)?.[0]
  return first !== undefined && /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(first)
}

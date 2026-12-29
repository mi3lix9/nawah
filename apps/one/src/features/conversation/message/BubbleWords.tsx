// The words in a bubble with the small print on their last line, when both run the same way, else under them. The message
// on its way and the one the server has are laid out alike, so nothing around it moves when the one takes the other's place.
import type { Block } from "@nawah/client"
import { dirOf, locale } from "@nawah/ui/i18n"
import type { ComponentProps, ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { cn } from "../../../ui/index.ts"
import { runsRtl } from "./bubble.ts"
import { Markdown } from "./Markdown.tsx"

const web = process.env.ONE_PLATFORM === "web"
/** Its beginning. Android gives a bubble around `max-height` the height of all its words, under the messages that follow. */
const BEGINNING = process.env.ONE_PLATFORM === "android" ? "h-60" : "max-h-60"
/** Letters that surely leave room for the time after them, on a narrow phone too. */
const SHORT = 20

/** Longer than this, a person's message starts folded. */
export const isLong = (body: string) => body.length > 700 || body.split("\n").length > 16

export const BubbleWords = ({
  body,
  blocks,
  meta,
  room = meta,
  folded = false,
  writing = false,
  onUnfold,
  ...words
}: {
  body: string
  blocks: ReadonlyArray<Block>
  /** The small print, and what holds its place: as wide as it will be. */
  meta: ReactNode
  room?: ReactNode
  /** Only its beginning shows. */
  folded?: boolean
  writing?: boolean
  /** Shows the rest of a folded one. */
  onUnfold: () => void
} & Omit<ComponentProps<typeof Markdown>, "blocks" | "tail">) => {
  const tucked =
    !folded &&
    blocks.at(-1)?.type === "paragraph" &&
    runsRtl(body) === (dirOf(locale()) === "rtl") &&
    // On a phone the time that doesn't fit on the last line would leave it empty: a longer message gives it its own.
    (web || (body.length <= SHORT && !body.includes("\n")))
  return (
    <>
      <div className={cn("relative min-w-0", folded && [BEGINNING, "overflow-hidden"])}>
        <div className={cn("flex min-w-0 flex-col gap-1.5 [@media(pointer:fine)]:select-text", writing && "caret")}>
          <Markdown
            {...words}
            blocks={blocks}
            // Holds the small print's place at the end of the last line; it is drawn over it, in the corner.
            tail={
              tucked ? (
                <span aria-hidden="true" className="invisible ms-3 inline-flex h-0 overflow-hidden align-bottom">
                  {room}
                </span>
              ) : null
            }
          />
        </div>
        {tucked ? <span className="absolute end-0 -bottom-0.75 flex">{meta}</span> : null}
      </div>
      {folded ? (
        <button
          type="button"
          className="-mb-2 flex min-h-hit items-center self-start text-sub font-semibold text-accent-text"
          onClick={onUnfold}
        >
          {t("talk.readMore")}
        </button>
      ) : null}
      {tucked ? null : <span className="-mt-0.5 flex justify-end">{meta}</span>}
    </>
  )
}

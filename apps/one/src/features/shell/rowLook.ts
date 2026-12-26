// One look for a row of any list beside a conversation: chats, Channels, people.
import { cn } from "../../ui/index.ts"
import { ringInside } from "../../ui/press.ts"

/** `side-row` is what the strip of photos narrows (app/shell.css). */
export const rowLook = cn(
  "side-row relative mx-2 flex min-h-row w-[calc(100%-16px)] items-center gap-3 rounded-control px-2 py-1.5 text-start text-ink",
  "hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)] aria-[current=page]:bg-selected",
  ringInside,
)

/** A row's menu button beside it: for a pointer over the row and for the keyboard (app/shell.css). The row's box is
 *  `group/row relative`. */
export const dotsLook = (open: boolean) =>
  cn(
    "rail-fade row-dots absolute end-3 top-1/2 -mt-5.5 flex rounded-pill bg-bg shadow-(--shadow)",
    open && "row-dots-open",
  )

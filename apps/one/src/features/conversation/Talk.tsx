// The frame of every conversation (a chat, a Room, a Thread, a Bot's Thread, a channel): the messages fill it, and the top
// bar and the composer float over them. Their real heights keep the first and the last message clear.
import { type ReactNode, useState } from "react"
import { useVisible } from "../../app/visible.ts"
import { cn, KeepLive } from "../../ui/index.ts"
import { useNoticeFoot } from "../../ui/noticePlace.ts"
import { type Raised, RaiseCtx } from "./composer/raise.tsx"
import { TalkWidth } from "./message/room.ts"
import { useHeight, useWidth } from "./useHeight.ts"

export interface Insets {
  readonly top: number
  readonly bottom: number
}

export const Talk = ({
  label,
  head,
  foot,
  children,
  ...data
}: {
  label: string
  head: ReactNode
  foot: ReactNode
  /** The messages, with how much of them the bar and the composer cover. */
  children: (insets: Insets) => ReactNode
  "data-thread"?: string
  "data-channel"?: string
}) => {
  // What they are most of the time: a wrong guess moves the messages after the first frame.
  const [top, headRef] = useHeight(process.env.ONE_PLATFORM === "web" ? 72 : 64)
  const [bottom, footRef] = useHeight(68)
  const [width, ref] = useWidth()
  useNoticeFoot(useVisible() ? bottom : 0)
  const [raised] = useState<{ current: Raised | null }>(() => ({ current: null }))
  return (
    <RaiseCtx value={raised}>
      <section ref={ref} aria-label={label} className="relative flex min-h-0 min-w-0 flex-1 flex-col" {...data}>
        <div ref={headRef} className="absolute inset-x-0 top-0 z-20 flex flex-col gap-2">
          {head}
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <TalkWidth.Provider value={width}>{children({ top, bottom })}</TalkWidth.Provider>
        </div>
        <div ref={footRef} className="talk-foot absolute inset-x-0 bottom-0 z-20">
          <div className="mx-auto flex w-full max-w-column flex-col">{foot}</div>
        </div>
      </section>
    </RaiseCtx>
  )
}

/** What stands in the messages' place, clear of the bar and the composer: loading, an error, nothing yet. */
export const TalkSpace = ({
  insets,
  className,
  children,
}: {
  insets: Insets
  className?: string
  children: ReactNode
}) => (
  <div
    className={cn("mx-auto flex min-h-0 w-full max-w-column flex-1 flex-col overflow-y-auto px-3", className)}
    style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }}
  >
    <KeepLive />
    {children}
  </div>
)

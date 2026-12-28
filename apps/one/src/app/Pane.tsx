// One pane: its place, what it stands on, and the edge a finger pulls it back by.
import { useGesture } from "one/gestures"
import { type ReactNode, startTransition, useEffect, useState } from "react"
import { Doodles } from "../features/conversation/Doodles.tsx"
import { fadeOf, useDrag } from "../motion/index.ts"
import { Latch } from "../session/gate.tsx"
import { outOfReach, OWN_VIEW } from "../ui/outOfReach.ts"
import { cn } from "../ui/index.ts"
import { KeyboardRoom, useFieldInSight } from "../ui/KeyboardRoom.tsx"
import { useKeyboardUp } from "../ui/keyboardUp.ts"
import { dir } from "./appearance.ts"
import { capture } from "./capture.ts"
import type { Box, PaneId } from "./panes.ts"
import type { PaneMotion } from "./usePaneMotion.ts"
import { OnScreen } from "./visible.ts"

const web = process.env.ONE_PLATFORM === "web"
const android = process.env.ONE_PLATFORM === "android"
/** An iPhone on its side: with one pane its ground reaches the edges, and what is on it stays clear of the camera. */
export const OWN_SIDES = process.env.ONE_PLATFORM === "ios"
export const SIDES = { paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }
const TOP = "env(safe-area-inset-top)"
const BOTTOM = "env(safe-area-inset-bottom)"
/** Wide enough to find with a thumb, narrow enough to leave the first letters of a row alone. */
const GRIP = 20
/** The pane on top has drawn what it opens with, on a slow phone too. */
const AFTER = 1500

export const Wallpaper = () => (
  <div aria-hidden="true" className="chat-wallpaper pointer-events-none absolute inset-0 overflow-hidden">
    {web ? null : <Doodles />}
  </div>
)

export const Pane = ({
  id,
  box,
  label,
  single,
  ground,
  covered,
  grip,
  motion,
  onLeave,
  children,
}: {
  id: PaneId
  box: Box
  label: string | undefined
  single: boolean
  /** `glass`: a card over the wallpaper. `none`: the wallpaper itself. `inside`: drawn on the list's own card. `page`: a
   *  plain page, to the edges of the screen with one pane. */
  ground: "glass" | "none" | "inside" | "page"
  /** With one pane: open, under another. */
  covered: boolean
  /** It can be pulled off to the pane under it. */
  grip: boolean
  motion: PaneMotion
  onLeave: () => void
  children: ReactNode
}) => {
  const moving = motion.moving && motion.drawn(id)
  // Under another pane the browser hides it. Natively it stays drawn under the opaque pane: One builds a hidden list's
  // rows again when it comes back, and it would come back empty for a moment.
  const visible = moving || (box.shown && (!covered || !web))
  // Opened by its address, a chat is what somebody waits for: the list under it is drawn after it.
  const [late, setLate] = useState(covered)
  const held = late && covered && !moving
  useEffect(() => {
    if (!late) return
    if (!held) return setLate(false)
    const timer = setTimeout(() => startTransition(() => setLate(false)), AFTER)
    return () => clearTimeout(timer)
  }, [late, held])
  const x = motion.value[id]
  const typing = useKeyboardUp()
  const inSight = useFieldInSight()
  const drag = useDrag({
    value: x,
    axis: "x",
    enabled: grip,
    // The same at rest and in flight: other numbers would mount the gesture again under the finger. A vertical move
    // stays with the list under the thumb.
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    limit: (at) => (dir === "rtl" ? Math.min(0, at) : Math.max(0, at)),
    onCatch: motion.caught,
    onMove: motion.held,
    onRelease: (release) => motion.released(id, release) && onLeave(),
  })
  const gripRef = useGesture(drag)
  const card = !single && ground === "glass"
  const Tag = id === "main" ? "main" : "aside"
  return (
    <Tag
      data-pane={id}
      aria-label={label}
      tabIndex={-1}
      {...outOfReach(!box.shown || covered)}
      className={cn(
        "absolute flex min-h-0 flex-col outline-none",
        OWN_VIEW,
        !single && (card || ground === "inside") && "overflow-hidden",
        card && "pane-card",
        single && moving && id !== "list" && "pane-lifted",
        moving && "pane-moving",
      )}
      style={{
        insetInlineStart: box.start ?? "auto",
        insetInlineEnd: box.end ?? "auto",
        ...(box.width === null ? {} : { width: box.width }),
        top: card || ground === "inside" ? `calc(8px + ${TOP})` : 0,
        bottom: card ? `calc(8px + ${BOTTOM})` : ground === "inside" ? `calc(8px + var(--bar) + ${BOTTOM})` : 0,
        ...(card || ground === "inside"
          ? {}
          : { paddingTop: TOP, ...(id === "list" ? {} : { paddingBottom: typing ? 0 : BOTTOM }) }),
        ...(OWN_SIDES && single ? SIDES : {}),
        visibility: visible ? "visible" : "hidden",
        // Android still draws the inline SVG of what is only `visibility: hidden` (One 3.11.1).
        opacity: visible ? 1 : 0,
        // Android gives a swipe to a list under the finger also when another pane covers it, and the page on top would
        // not scroll (One 3.11.1; `pointer-events` here doesn't stop it). At rest it waits beside the screen.
        ...(android && covered && !moving ? { transform: "translateX(200vw)" } : {}),
      }}
      motion={moving ? { translateX: motion.offset[id], opacity: fadeOf(x) } : undefined}
    >
      {!single || (!web && !visible) ? null : ground === "page" ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-bg" />
      ) : (
        <Wallpaper />
      )}
      {ground === "glass" ? (
        <div aria-hidden="true" className="pane-ground pointer-events-none absolute inset-0" />
      ) : null}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" {...inSight}>
        <OnScreen value={box.shown && !covered}>
          <Latch closed={covered}>{held ? null : children}</Latch>
        </OnScreen>
      </div>
      {/* The list's tabs stay under the keyboard, as in the system's own apps. */}
      {id === "list" ? null : <KeyboardRoom />}
      {grip ? (
        // While the pane moves, all of it can be caught; at rest, only its edge.
        <div
          ref={gripRef}
          aria-hidden="true"
          data-grip=""
          className="absolute inset-y-0 start-0 z-50"
          style={{ width: moving ? "100%" : GRIP }}
          // A mouse leaves the edge at once: the messages under it shouldn't take it for a hover.
          onPointerDown={capture}
        />
      ) : null}
    </Tag>
  )
}

// What makes the room under the messages higher or lower, and how the list goes along.
// The composer's pill grows by a row (what I reply to, a link's preview) and shrinks when that goes or is sent. It is laid out
// once; its glass, the row and the list over it are drawn where they were and take the way together: all three follow one
// value on the quick spring.
import { fadeMs } from "@nawah/ui/tokens"
import { useDerive, useValue, type Value, Values } from "one/values"
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react"
import { reducedMotion, snappy, spring } from "../../../motion/index.ts"
import { cn } from "../../../ui/index.ts"

const web = process.env.ONE_PLATFORM === "web"

/** The pill has just been laid out anew: `lift` is how much lower than its place (less than 0: higher) all of it is drawn. */
export interface Raised {
  readonly lift: Value<number>
  /** By the page's clock. */
  readonly at: number
}
/** From a conversation's composer to its list (Talk). */
export const RaiseCtx = createContext<{ current: Raised | null }>({ current: null })
/** The composer's height and the list's room for it come in one frame. */
const SAME_FRAME = 100
export const takeRaised = (from: { current: Raised | null }): Raised | null => {
  const raised = from.current
  from.current = null
  return raised && performance.now() - raised.at < SAME_FRAME ? raised : null
}

/** A line over the composer comes and goes: `box` has its height at once, or none, and the list takes that way on the spring. */
export const useLineRaise = (shown: boolean) => {
  const told = useContext(RaiseCtx)
  const box = useRef<HTMLDivElement>(null)
  const lift = useValue(0)
  const was = useRef({ shown, height: 0 })
  useLayoutEffect(() => {
    const before = was.current
    const height = Math.round(box.current?.getBoundingClientRect?.().height ?? 0)
    was.current = { shown, height }
    if (!web || shown === before.shown || reducedMotion()) return
    const speed = lift.velocity()
    lift.set(lift.get() + height - before.height)
    told.current = { lift, at: performance.now() }
    void spring(lift, 0, snappy, speed)
  }, [shown])
  return box
}

/** A message was sent this long ago at most when what it left makes the pill lower. */
const SENT = 300

export const usePillRaise = (o: { readonly sent: number; readonly editing: boolean }) => {
  const told = useContext(RaiseCtx)
  const pill = useRef<HTMLDivElement>(null)
  const rows = useRef<HTMLDivElement>(null)
  const lift = useValue(0)
  const alpha = useValue(1)
  /** The way of a row that comes or goes; 0: the rows stay, and only move along. */
  const way = useRef(0)
  const latest = useRef(o)
  latest.current = o
  const sentAt = useRef(0)
  const sent = useRef(o.sent)
  if (sent.current !== o.sent) {
    sent.current = o.sent
    sentAt.current = Date.now()
  }
  const [landed, setLanded] = useState(0)
  useLayoutEffect(() => {
    if (!web || !pill.current || !rows.current) return
    let was: { h: number; r: number; editing: boolean } | null = null
    const read = () => {
      const [h, r] = [pill, rows].map((x) => Math.round(x.current?.getBoundingClientRect().height ?? 0)) as [
        number,
        number,
      ]
      const { editing } = latest.current
      const before = was
      was = { h, r, editing }
      // What I type makes room at once, where the caret is; so does an edit, with its buttons.
      if (!before || h === before.h || editing || before.editing) return
      if (r === before.r && Date.now() - sentAt.current > SENT) return
      const comes = before.r === 0 && r > 0
      if (reducedMotion()) {
        if (!comes) return
        alpha.set(0)
        return void alpha.setSource(Values.timing(1, { duration: fadeMs }))
      }
      const speed = lift.velocity()
      const from = lift.get() + h - before.h
      way.current = (before.r === 0) === (r === 0) ? 0 : Math.abs(r - before.r)
      lift.set(from)
      told.current = { lift, at: performance.now() }
      void spring(lift, 0, snappy, speed).then((there) => there && setLanded((n) => n + 1))
    }
    const seen = new ResizeObserver(read)
    seen.observe(pill.current)
    seen.observe(rows.current)
    return () => seen.disconnect()
  }, [])
  const part = () => (way.current === 0 ? 0 : Math.min(1, Math.abs(lift.get()) / way.current))
  const comes = useDerive(() => (lift.get() > 0 ? 1 - part() : 1) * alpha.get(), [])
  const goes = useDerive(() => (lift.get() < 0 ? part() : 0), [])
  return { pill, rows, lift, comes, goes, landed }
}
export type PillRaise = ReturnType<typeof usePillRaise>

/** The pill's glass: a box of its own, so that only it changes its size on the way. */
export const Ground = ({ lift }: { lift: Value<number> }) =>
  web ? (
    <div aria-hidden="true" className="glass absolute inset-x-0 bottom-0 rounded-sheet" motion={{ top: lift }} />
  ) : null

/** The rows at the pill's top; `children` null: none. The last ones are seen until they are gone. */
export const Raising = ({ by, children, more }: { by: PillRaise; children: ReactNode; more: ReactNode }) => {
  const last = useRef<ReactNode>(null)
  const [leaving, setLeaving] = useState<ReactNode>(null)
  const some = children !== null
  const [had, setHad] = useState(some)
  if (some !== had) {
    setHad(some)
    setLeaving(some || !web || reducedMotion() ? null : last.current)
  }
  if (some) last.current = children
  useLayoutEffect(() => {
    if (leaving === null) return
    const timer = setTimeout(() => setLeaving(null), 600)
    return () => clearTimeout(timer)
  }, [leaving])
  const { landed } = by
  const [seen, setSeen] = useState(landed)
  if (seen !== landed) {
    setSeen(landed)
    setLeaving(null)
  }
  return (
    <>
      {leaving === null ? null : (
        <div
          aria-hidden="true"
          inert
          data-leaving=""
          className="absolute inset-x-0 top-0"
          motion={{ translateY: by.lift, opacity: by.goes }}
        >
          {leaving}
        </div>
      )}
      <div
        ref={by.rows}
        className={cn("relative flex flex-col")}
        {...(web ? { motion: { translateY: by.lift, opacity: by.comes } } : {})}
      >
        {children}
        {more}
      </div>
    </>
  )
}

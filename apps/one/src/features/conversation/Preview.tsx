// What a phone shows of a chat with unread messages while its list still looks for the first of them: those messages
// themselves, where the list will have them. The list starts at its end and finds the place by heights it guesses, which
// takes half a second; then it stands there and this goes, and nothing on screen changes.
import { useLayoutEffect, useRef, useState } from "react"
import type { Row } from "./MessageList.tsx"
import type { Insets } from "./Talk.tsx"
import { TalkSkeleton } from "./TalkSkeleton.tsx"

const IOS = process.env.ONE_PLATFORM === "ios"

/** More rows than a phone's screen has, most of the time: the last ones are under its edge. */
const MOST = 14

/** `from`: the first unread row. `gap`: the space the list keeps to the bar and to the message box. */
export const Preview = ({
  rows,
  from,
  insets,
  gap,
}: {
  rows: ReadonlyArray<Row>
  from: number
  insets: Insets
  gap: number
}) => {
  const box = useRef<HTMLDivElement>(null)
  const unread = useRef<HTMLDivElement>(null)
  const few = rows.length - from <= MOST
  /** The unread ones don't fill the screen: the list is at its end then, with older ones over them. */
  const [end, setEnd] = useState(false)
  const [placed, setPlaced] = useState(!few)
  useLayoutEffect(() => {
    if (!few) return
    const room = (box.current?.getBoundingClientRect().height ?? 0) - insets.top - insets.bottom - 2 * gap
    setEnd((unread.current?.getBoundingClientRect().height ?? 0) < room)
    setPlaced(true)
  }, [])
  return (
    <>
      {/* The slide's placeholders stay while this measures: iOS shows that moment, and it was empty. */}
      {IOS && !placed ? (
        <div className="absolute inset-0 flex">
          <TalkSkeleton insets={insets} quiet />
        </div>
      ) : null}
      <div
        ref={box}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col overflow-hidden"
        style={{
          justifyContent: end ? "flex-end" : "flex-start",
          paddingTop: end ? 0 : insets.top + gap,
          paddingBottom: end ? insets.bottom + gap : 0,
          opacity: placed ? 1 : 0,
        }}
      >
        {end
          ? rows.slice(Math.max(0, from - MOST), from).map((r) => (
              <div key={r.key} className="shrink-0">
                {r.node}
              </div>
            ))
          : null}
        <div ref={unread} className="flex shrink-0 flex-col">
          {rows.slice(from, from + MOST).map((r) => (
            <div key={r.key}>{r.node}</div>
          ))}
        </div>
      </div>
    </>
  )
}

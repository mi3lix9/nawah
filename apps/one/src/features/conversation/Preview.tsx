// What a phone shows of a chat with unread messages while its list still looks for the first of them: those messages
// themselves, where the list will have them. The list starts at its end and finds the place by heights it guesses, which
// takes half a second; then it stands there and this goes, and nothing on screen changes.
import type { Row } from "./MessageList.tsx"
import type { Insets } from "./Talk.tsx"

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
  // The unread ones fill the screen, all but always.
  const older = rows.length - from <= MOST ? rows.slice(Math.max(0, from - MOST), from) : []
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex flex-col overflow-hidden"
      style={{ paddingTop: insets.top + gap, paddingBottom: insets.bottom + gap }}
    >
      {/* The room the unread ones leave, if any: the list is at its end then. The older ones stand on its lower edge and
          go on up under the bar. Nothing is measured, so the first frame is the right one. */}
      <div className="flex min-h-0 flex-[1_1_0px] flex-col justify-end">
        {older.map((r) => (
          <div key={r.key} className="shrink-0">
            {r.node}
          </div>
        ))}
      </div>
      <div className="flex shrink-0 flex-col">
        {rows.slice(from, from + MOST).map((r) => (
          <div key={r.key}>{r.node}</div>
        ))}
      </div>
    </div>
  )
}

// While an Approval is pressed, every Approval stays as it was drawn: one that closes at that moment becomes a line, and
// the button under the finger would be another card's.
import type { Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { ApprovalCard } from "./Approval.tsx"
import { makePress } from "./press.ts"

const press = makePress()

/** The value, or while an Approval is pressed the one from before the press. */
export const useWhilePressed = <A,>(value: A): A => {
  const held = useSyncExternalStore(press.subscribe, press.held, press.held)
  const kept = useRef(value)
  if (!held) kept.current = value
  return kept.current
}

/** One card's part in it. The window hears the end too: a mouse may be let go outside the card. */
const holder = () => {
  let down = false
  const end = () => {
    if (!down) return
    down = false
    globalThis.removeEventListener?.("pointerup", end, true)
    globalThis.removeEventListener?.("pointercancel", end, true)
    press.up()
  }
  const start = () => {
    if (down) return
    down = true
    globalThis.addEventListener?.("pointerup", end, true)
    globalThis.addEventListener?.("pointercancel", end, true)
    press.down()
  }
  return { start, end }
}

/** What the card needs of its message: the Inbox shows an Approval whose message isn't loaded. */
type CardMessage = Pick<Message, "id" | "ref" | "authorId" | "conversationId" | "createdAt" | "body" | "deciderId">

/** One that isn't loaded is in no flow yet, so it isn't counted among the others there. */
const whole = (m: CardMessage) => ({ threadRootId: m.id, ...m }) as Message

export const HeldCard = (now: { m: CardMessage; store: Store }) => {
  const { m, store } = useWhilePressed(now)
  const [{ start, end }] = useState(holder)
  // A card that goes away under the finger never hears the end of the press.
  useEffect(() => end, [end])
  return (
    <div className="contents" onPointerDown={start} onPointerUp={end} onPointerCancel={end}>
      <ApprovalCard m={whole(m)} store={store} />
    </div>
  )
}

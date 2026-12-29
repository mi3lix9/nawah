import { One, useKeyboardValues, useSafeAreaInsets, useWindowSize } from "one"
import { useDerive } from "one/values"
import { useEffect, useRef } from "react"
import { useCovered } from "./behind" // no extension: the platform file wins

/** The overlay it stands in; none: the page. */
type Overlay = { readonly current: unknown }

const IOS = process.env.ONE_PLATFORM === "ios"

/**
 * iOS lays the keyboard over the window: this, at the end of a column that already stays clear of the system's bar, is as
 * tall as the rest of the keyboard, and moves with it. (Android makes the window smaller; the web: keyboardRoom.web.ts.)
 */
export const KeyboardRoom = ({ of }: { of?: Overlay }) => (IOS ? <Room {...(of ? { of } : {})} /> : null)

const Room = ({ of }: { of?: Overlay }) => {
  const { height } = useKeyboardValues()
  const { bottom } = useSafeAreaInsets()
  // A sheet's field: the sheet stands on the keyboard, and the page under it stays.
  const covered = useCovered(of)
  const room = useDerive(() => (covered ? 0 : Math.max(0, height.get() - bottom)), [height, bottom, covered])
  return <div aria-hidden="true" className="shrink-0" motion={{ height: room }} />
}

type Field = {
  scrollIntoView?: (o: { block: "center" }) => unknown
  getBoundingClientRect?: () => { bottom: number }
}
/** The strong-password panel says it is some 40 lower than it stands. */
const CLEAR = 56

/** For the box around a page that scrolls: what is typed in comes into sight over the keyboard, also when iOS makes that
 *  taller (its strong passwords). Spread what it gives. */
export const useFieldInSight = () => {
  const field = useRef<Field | null>(null)
  const win = useRef(0)
  win.current = useWindowSize().height
  useEffect(() => {
    if (!IOS) return
    let again: ReturnType<typeof setTimeout> | undefined
    const look = (top: number) => {
      const bottom = field.current?.getBoundingClientRect?.().bottom
      if (bottom !== undefined && bottom + CLEAR > top) field.current?.scrollIntoView?.({ block: "center" })
    }
    const show = (e: { endCoordinates: { height: number } }) => {
      const top = win.current - e.endCoordinates.height
      look(top)
      // The room under the page may still be growing.
      clearTimeout(again)
      again = setTimeout(() => look(top), 300)
    }
    const ends = [One.Keyboard.onEvent("keyboardDidShow", show), One.Keyboard.onEvent("keyboardDidChangeFrame", show)]
    return () => {
      clearTimeout(again)
      ends.forEach((end) => end())
    }
  }, [])
  return IOS
    ? {
        onFocus: (e: { target: unknown }) => void (field.current = e.target as Field),
        onBlur: () => void (field.current = null),
      }
    : {}
}

import { useKeyboardValues, useSafeAreaInsets } from "one"
import { useDerive } from "one/values"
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

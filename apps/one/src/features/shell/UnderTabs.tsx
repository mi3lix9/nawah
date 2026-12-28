import { useKeyboardValues } from "one"
import { useDerive } from "one/values"
import { createContext, useContext } from "react"

/** How much of the list pane the system's tab bar covers (an iPhone); 0 where our own stands under the list. */
export const TabsOver = createContext(0)

/** The end of every list that may stand in the list pane: its last row comes clear of the bar over it, and of the keyboard. */
export const UnderTabs = () => {
  const bar = useContext(TabsOver)
  return bar > 0 ? <Room bar={bar} /> : null
}

const Room = ({ bar }: { bar: number }) => {
  const { height } = useKeyboardValues()
  const room = useDerive(() => Math.max(bar, height.get()), [height, bar])
  return <div aria-hidden="true" className="shrink-0" motion={{ height: room }} />
}

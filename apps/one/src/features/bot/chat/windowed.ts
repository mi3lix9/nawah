// A long list draws what is near the screen: a first page, and another each time its end comes close.
import { useState } from "react"

const PAGE = 40

export const useWindowed = (total: number, key: string) => {
  const [at, setAt] = useState({ key, shown: PAGE })
  // Another list, or another search, starts from its top.
  const shown = at.key === key ? at.shown : PAGE
  return {
    shown,
    more: (e: { currentTarget: { scrollHeight: number; scrollTop: number; clientHeight: number } }) => {
      const { scrollHeight, scrollTop, clientHeight } = e.currentTarget
      if (shown < total && scrollHeight - scrollTop - clientHeight < 600) setAt({ key, shown: shown + PAGE })
    },
  }
}

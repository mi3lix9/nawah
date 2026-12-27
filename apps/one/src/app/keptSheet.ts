// A sheet of one area: which one is asked for, and the last one while it leaves the screen.
import { useRef } from "react"
import { type Sheet, useUi } from "./ui.ts"

export interface KeptSheet<S extends Sheet> {
  readonly sheet: S
  readonly open: boolean
  /** Opened again it starts anew. */
  readonly turn: number
}

/** The open sheet when it `is` one of these; on its way out it keeps what it showed. */
export const useKeptSheet = <S extends Sheet>(is: (s: Sheet) => s is S): KeptSheet<S> | null => {
  const asked = useUi((u) => u.sheet)
  const last = useRef<KeptSheet<S> | null>(null)
  if (asked !== null && is(asked)) {
    const was = last.current
    if (was?.sheet !== asked || !was.open) last.current = { sheet: asked, open: true, turn: (was?.turn ?? 0) + 1 }
  } else if (last.current?.open) last.current = { ...last.current, open: false }
  return last.current
}

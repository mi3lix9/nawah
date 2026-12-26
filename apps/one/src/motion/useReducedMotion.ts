import { useReducedMotion as useSetting } from "one"
import { useEffect } from "react"
import { readerSays } from "./reduced.ts"

/** The system's Reduce Motion setting; re-renders when it changes. The root layout calls it once, so that `spring`,
 *  which is not a component, follows the setting on native too. */
export const useReducedMotion = (): boolean => {
  const on = useSetting()
  useEffect(() => readerSays(on), [on])
  return on
}

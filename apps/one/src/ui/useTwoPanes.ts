import { useWindowSize } from "one"
import { twoPanes } from "./panes.ts"

export const useTwoPanes = () => {
  const { width, height } = useWindowSize()
  return twoPanes(width, height)
}

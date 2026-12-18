import { useWindowDimensions } from "react-native"
import { sizeClassFor } from "./size.ts"

/** Follows rotation, folding and split-screen: the window, not the device. */
export const useSizeClass = () => {
  const { width, height } = useWindowDimensions()
  return sizeClassFor(width, height)
}

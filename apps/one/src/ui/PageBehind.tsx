import type { ReactNode } from "react"
import { useCovered } from "./behind" // no extension: the platform file wins

/** The app under the overlays, in the native root layout: out of a screen reader's reach while one is open. */
export const PageBehind = ({ children }: { children: ReactNode }) => (
  <div inert={useCovered()} className="flex min-h-0 flex-1 flex-col">
    {children}
  </div>
)

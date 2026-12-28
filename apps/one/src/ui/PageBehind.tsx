import type { ReactNode } from "react"
import { useCovered } from "./behind" // no extension: the platform file wins
import { cn } from "./cn.ts"
import { outOfReach, OWN_VIEW } from "./outOfReach.ts"

/** The app under the overlays, in the native root layout: out of a screen reader's reach while one is open. */
export const PageBehind = ({ children }: { children: ReactNode }) => (
  <div {...outOfReach(useCovered())} className={cn("flex min-h-0 flex-1 flex-col", OWN_VIEW)}>
    {children}
  </div>
)

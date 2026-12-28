import type { ReactNode } from "react"
import { cn, KeepLive } from "../../ui/index.ts"
import { UnderTabs } from "../shell/UnderTabs.tsx"

/** What stands in the posts' place: on a card over the wallpaper, plain in the tab. */
export const Stand = ({ card, top, children }: { card: boolean; top: number; children: ReactNode }) => (
  <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4" style={{ paddingTop: top + 16 }}>
    <KeepLive />
    <div className={cn("m-auto flex w-full max-w-95 flex-col", card && "glass rounded-sheet")}>{children}</div>
    <UnderTabs />
  </div>
)

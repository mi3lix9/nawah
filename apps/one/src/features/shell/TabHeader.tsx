// The top of every tab's list (Chats, Feed, Contacts, Settings). With one pane: a big title with its actions, then the
// search under it. Beside a conversation, or on a phone on its side, one row: the search, then the action. The search
// keeps its place in the tree, so folding the window doesn't take the keyboard from it.
import type { ReactNode } from "react"
import { useLayout } from "../../app/layout.ts"
import { backToChats } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { cn, IconButton } from "../../ui/index.ts"
import { MyPhotoButton } from "../settings/AccountSheet.tsx"

export const TabHeader = ({
  title,
  menu,
  action,
  rail = false,
  titled = false,
  children,
}: {
  title: ReactNode
  /** Buttons before the action (the Feed's search and ⋯). */
  menu?: ReactNode
  action?: ReactNode
  /** The strip of photos: only the way back to all chats. */
  rail?: boolean
  /** The title stays beside a conversation too (a company's name, which opens its menu). */
  titled?: boolean
  children?: ReactNode
}) => {
  const { panes, size } = useLayout()
  const single = panes === 1
  const short = size === "short"
  const stacked = !rail && !short && (single || titled)
  if (!stacked && !rail && !children && !menu && !action) return null
  return (
    <header
      className={cn(
        "shrink-0",
        single && stacked
          ? "flex flex-col gap-3 px-4 pt-2 pb-3"
          : stacked
            ? "px-3 pt-1.5 pb-2"
            : "flex h-14 items-center px-3",
      )}
    >
      {stacked ? (
        <div className="flex h-11 items-center gap-2">
          {single ? <MyPhotoButton /> : null}
          <h1
            className={cn(
              "m-0 min-w-0 flex-1 truncate font-bold",
              single ? "text-page text-accent-text" : "text-name text-ink",
            )}
          >
            {title}
          </h1>
          {menu}
          {action}
        </div>
      ) : rail ? (
        <IconButton
          label={t("common.backToChats")}
          icon="back"
          size={20}
          className="-ms-2.5 h-11 w-11 shrink-0 rounded-full"
          onClick={backToChats}
        />
      ) : null}
      <div className={cn("flex min-w-0 items-center gap-2", !stacked && "rail-fade flex-1")} inert={rail}>
        {stacked && single ? null : <MyPhotoButton />}
        {children ?? <span className="flex-1" />}
        {stacked || rail ? null : menu}
        {stacked || rail ? null : action}
      </div>
    </header>
  )
}

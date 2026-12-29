// The top of every tab's list: one row with the search and the tab's action, the same at every size, so folding the
// window doesn't take the keyboard from the search. A tab without a search shows its name there.
import type { ReactNode } from "react"
import { backToChats } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { cn, IconButton } from "../../ui/index.ts"
import { SearchButton } from "./SearchButton.tsx"

/** The strip of photos: all there is of a closed list, or beside an open Group's Rooms. */
export type Rail = "closed" | "rooms" | null

export const TabHeader = ({
  title,
  lead,
  menu,
  action,
  rail = null,
  titled = false,
  children,
}: {
  title: ReactNode
  /** Before the search: my photo. */
  lead?: ReactNode
  /** Buttons before the action (the Feed's search and ⋯). */
  menu?: ReactNode
  action?: ReactNode
  rail?: Rail
  /** The title has a row of its own over the search (a company's name, which opens its menu). */
  titled?: boolean
  children?: ReactNode
}) => {
  const { single, toggleList } = useShell()
  // Beside a page that one has the heading.
  const Title = single ? "h1" : "h2"
  const stacked = titled && children !== undefined && rail === null
  return (
    <header className="flex shrink-0 flex-col px-3 pt-3 pb-2 short:pt-1.5 short:pb-0.5">
      {rail ? (
        // A closed list opens again and keeps the open chat; beside a Group's Rooms it is the way out of the Group.
        <IconButton
          label={t(rail === "closed" ? "list.reopen" : "folders.all")}
          icon="back"
          className={cn("-ms-1 shrink-0", rail === "closed" && "-scale-x-100")}
          onClick={rail === "closed" ? toggleList : backToChats}
        />
      ) : null}
      {/* The strip has no search field, and search opens the list to show one. */}
      {rail === "closed" ? (
        <span className="-ms-1 flex">
          <SearchButton />
        </span>
      ) : null}
      {/* What stands first and last hangs 4 over the edge, and Android takes a touch only inside the row: it reaches that far. */}
      {stacked ? (
        <div className="-me-1 flex min-h-hit items-center gap-2 pe-1 pb-2">
          <Title className="m-0 min-w-0 flex-1 text-title font-bold">{title}</Title>
          {menu}
          {action}
        </div>
      ) : null}
      <div className={cn("-mx-1 flex min-w-0 items-center gap-2 px-1", rail && "hidden")}>
        {lead}
        {/* The search stands in its place: said, not shown. */}
        {children && !stacked ? <Title className="sr-only">{title}</Title> : null}
        {children || (
          <Title className="m-0 min-h-hit min-w-0 flex-1 truncate px-1 py-2 text-title font-bold">{title}</Title>
        )}
        {/* A tab without a search field still leads to the search. */}
        {children || rail || menu ? null : <SearchButton />}
        {stacked ? null : menu}
        {stacked ? null : action}
      </div>
    </header>
  )
}

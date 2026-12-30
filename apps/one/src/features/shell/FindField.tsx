// The one search field over the lists. A press on it opens the search in the list's place; it is the same element
// before and after, so the keyboard stays with it.
import { type ReactNode, useEffect, useRef } from "react"
import { useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { cn, IconButton, SearchPill } from "../../ui/index.ts"
import { closeFind, firstFound, openFind, setFind } from "./findState.ts"

const android = process.env.ONE_PLATFORM === "android"

/** `off`: the list it stands over isn't on screen; the search is another list's. */
export const FindField = ({ trailing, off = false }: { trailing?: ReactNode; off?: boolean }) => {
  const find = useUi((u) => (off ? null : u.find))
  const field = useRef<HTMLDivElement>(null)
  const finding = find !== null
  // A text field on Android keeps a press to itself (One 3.11.1): it took the caret, and the search opened only with the
  // first letter. A button over it opens the search, which puts the caret in.
  const covered = android && !finding
  useEffect(() => {
    // Opened from elsewhere (⌘K, another screen's button): the words go here.
    if (finding) (field.current?.querySelector?.("input") as { focus: () => void } | null)?.focus()
    // Asked again for one chat while it is open: here too.
  }, [finding, find?.inside?.conversationId])
  return (
    <div ref={field} className={cn("relative flex min-w-0 flex-1 items-center gap-1", finding && "-ms-1")}>
      {finding ? <IconButton label={t("find.close")} icon="back" onClick={closeFind} /> : null}
      <SearchPill
        label={t(find?.inside ? "search.chat" : "list.search")}
        value={find?.query ?? ""}
        onChange={setFind}
        // Not on Android: a tap beside the filter's menu reached it through the field's label, and opened the search.
        {...(android ? {} : { onClick: openFind })}
        className="flex-1"
        trailing={finding ? null : trailing}
        autoComplete="off"
        enterKeyHint="search"
        maxLength={100}
        data-search-field=""
        aria-hidden={covered || undefined}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) firstFound.go?.()
        }}
      />
      {covered ? (
        <button
          type="button"
          aria-label={t("list.search")}
          className={cn("absolute inset-y-0 start-0 rounded-pill", trailing ? "end-hit" : "end-0")}
          onClick={openFind}
        />
      ) : null}
    </div>
  )
}

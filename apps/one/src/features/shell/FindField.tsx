// The one search field over the lists. A press on it opens the search in the list's place; it is the same element
// before and after, so the keyboard stays with it.
import { Gestures, useGesture } from "one/gestures"
import { type ReactNode, useEffect, useRef } from "react"
import { useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { IconButton, SearchPill } from "../../ui/index.ts"
import { closeFind, firstFound, openFind, setFind } from "./findState.ts"

const android = process.env.ONE_PLATFORM === "android"

export const FindField = ({ trailing }: { trailing?: ReactNode }) => {
  const find = useUi((u) => u.find)
  const field = useRef<HTMLDivElement>(null)
  const finding = find !== null
  // A text field on Android says nothing of a press (One 3.11.1): with `onClick` alone it took the caret, and the search
  // opened with the first letter.
  const tapped = useGesture(Gestures.tap({ enabled: !finding, onEnd: (_, ok) => ok && openFind() }))
  useEffect(() => {
    // Opened from elsewhere (⌘K, another screen's button): the words go here.
    if (finding) (field.current?.querySelector?.("input") as { focus: () => void } | null)?.focus()
    // Asked again for one chat while it is open: here too.
  }, [finding, find?.inside?.conversationId])
  return (
    <div ref={field} className="flex min-w-0 flex-1 items-center gap-1">
      {finding ? <IconButton label={t("find.close")} icon="back" className="-ms-1" onClick={closeFind} /> : null}
      <SearchPill
        ref={android ? tapped : undefined}
        label={t(find?.inside ? "search.chat" : "list.search")}
        value={find?.query ?? ""}
        onChange={setFind}
        onClick={openFind}
        className="flex-1"
        trailing={finding ? null : trailing}
        autoComplete="off"
        enterKeyHint="search"
        maxLength={100}
        data-search-field=""
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) firstFound.go?.()
        }}
      />
    </div>
  )
}

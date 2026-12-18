// The web's EmojiPicker (apps/web/src/features/conversation/view.ts): search, category tabs (Recent first when there
// are some), and one category's grid. Its query and tab are its own.
import { EMOJI_CATEGORIES, type Emoji, searchEmoji } from "@nawah/client"
import { useState } from "react"
import { useUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { cn, Icon } from "../../../ui/index.ts"

export const EmojiPicker = ({ onPick }: { onPick: (char: string) => void }) => {
  const recent = useUi((u) => u.recentEmoji)
  const [query, setQuery] = useState("")
  const [tab, setTab] = useState(recent.length > 0 ? "recent" : EMOJI_CATEGORIES[0]!.id)
  const category = EMOJI_CATEGORIES.find((c) => c.id === tab)
  const [heading, list]: [string, ReadonlyArray<Emoji>] = query.trim()
    ? [t("emoji.search"), searchEmoji(query)]
    : tab === "recent" && recent.length > 0
      ? [t("emoji.recent"), recent.map((char) => ({ char, words: [] }))]
      : [category?.label ?? EMOJI_CATEGORIES[0]!.label, category?.emojis ?? EMOJI_CATEGORIES[0]!.emojis]
  const tabButton = (id: string, label: string, icon: string | null) => {
    const on = !query.trim() && id === tab
    return (
      <button
        key={id}
        type="button"
        role="tab"
        aria-label={label}
        aria-selected={on}
        className={cn(
          "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-lg text-[var(--ink-2)] hover:bg-[var(--hover)]",
          on && "bg-[var(--selected)]",
        )}
        onClick={() => {
          setQuery("")
          setTab(id)
        }}
      >
        {icon ?? <Icon name="clock" size={16} />}
      </button>
    )
  }
  return (
    <>
      <div className="p-2 pb-1">
        <input
          type="search"
          aria-label={t("emoji.search")}
          placeholder={t("emoji.search")}
          className="h-9 w-full rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(k) => k.key === "Enter" && k.preventDefault()}
        />
      </div>
      <div
        role="tablist"
        aria-label={t("emojiCategories")}
        className="flex gap-0.5 overflow-x-auto border-b border-[var(--rule)] px-2 pb-1"
      >
        {recent.length > 0 ? tabButton("recent", t("emoji.recent"), null) : null}
        {EMOJI_CATEGORIES.map((c) => tabButton(c.id, c.label, c.icon))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <p className="sticky top-0 bg-[var(--bg)] py-1.5 text-xs font-medium text-[var(--muted)]">{heading}</p>
        {list.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--muted)]">{t("emoji.none")}</p>
        ) : (
          <div className="grid grid-cols-8">
            {list.map((x) => (
              <button
                key={x.char}
                type="button"
                aria-label={x.char}
                className="flex h-9 w-full items-center justify-center rounded-lg text-2xl hover:bg-[var(--hover)]"
                onClick={() => onPick(x.char)}
              >
                {x.char}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

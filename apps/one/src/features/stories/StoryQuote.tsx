// A reply or reaction to a story, quoted above the message: a thumbnail (photo, video still or a mini text card), the
// owner's name and "Story", or "Reacted ❤️ to the story". Once the story is gone: "⌛ Story expired", no picture.
// While it lives, tapping the quote opens it.
import { findStory, type Store } from "@nawah/client"
import { type StoryRef, storyOwnerKey } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { cn } from "../../ui/index.ts"
import { openStories, ownerView } from "./data.ts"
import { StoryPicture } from "./parts.tsx"

export const StoryQuote = ({ quote, store }: { quote: StoryRef; store: Store }) => {
  const owner = ownerView(store, quote.owner)
  const live = !quote.expired && quote.content !== null ? findStory(store, quote.storyId) : null
  const what = quote.expired
    ? t("story.expired")
    : quote.reaction
      ? t("story.reactedTo", { emoji: quote.reaction })
      : t("story.one")
  return (
    <button
      type="button"
      data-story-quote=""
      disabled={!live}
      aria-label={`${owner.mine ? t("story.mine") : owner.name}: ${what}`}
      onClick={() => live && openStories(storyOwnerKey(quote.owner), { storyId: quote.storyId, only: true })}
      className={cn(
        "relative mb-1 flex w-full min-w-0 items-center gap-2 rounded-md bg-[color-mix(in_srgb,currentColor_10%,transparent)] py-1 ps-3 pe-2 text-start text-[13px] leading-snug before:absolute before:inset-y-1 before:start-1 before:w-[3px] before:rounded-full before:bg-current",
        live && "hover:bg-[color-mix(in_srgb,currentColor_16%,transparent)]",
      )}
    >
      {quote.content && !quote.expired ? (
        <span className="h-10 w-7 shrink-0 overflow-hidden rounded-[5px]">
          <StoryPicture content={quote.content} size="mini" />
        </span>
      ) : (
        <span aria-hidden="true" className="text-base">
          ⌛
        </span>
      )}
      <span className="flex min-w-0 flex-col">
        <span dir="auto" className="truncate font-semibold">
          {owner.mine ? t("story.mine") : owner.name}
        </span>
        <span className="truncate opacity-80">{what}</span>
      </span>
    </button>
  )
}

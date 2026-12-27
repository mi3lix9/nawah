// A reply or reaction to a story, quoted above the message: a thumbnail (photo, video still or a mini text card), the
// owner's name and "Story", or "Reacted ❤️ to the story". Once the story is gone: "This Story has ended", no picture.
// While it lives, tapping the quote opens it.
import { findStory, type Store } from "@nawah/client"
import { type StoryRef, storyOwnerKey } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { Icon } from "../../ui/index.ts"
import { QuoteFrame } from "../conversation/message/parts.tsx"
import { openStories, ownerView } from "./data.ts"
import { StoryPicture } from "./parts.tsx"

export const StoryQuote = ({ quote, store, mine }: { quote: StoryRef; store: Store; mine?: boolean }) => {
  const owner = ownerView(store, quote.owner)
  const live = !quote.expired && quote.content !== null ? findStory(store, quote.storyId) : null
  const what = quote.expired
    ? t("sto.ended")
    : quote.reaction
      ? t("story.reactedTo", { emoji: quote.reaction })
      : t("story.one")
  return (
    <QuoteFrame
      data="data-story-quote"
      className="mb-1"
      mine={mine ?? false}
      color={owner.color}
      disabled={!live}
      label={`${owner.mine ? t("story.mine") : owner.name}: ${what}`}
      onClick={() => live && openStories(storyOwnerKey(quote.owner), { storyId: quote.storyId, only: true })}
      lead={
        quote.content && !quote.expired ? (
          <span className="h-10 w-7 shrink-0 overflow-hidden rounded-tight">
            <StoryPicture content={quote.content} size="mini" />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="flex h-10 w-7 shrink-0 items-center justify-center rounded-tight bg-[color-mix(in_srgb,currentColor_12%,transparent)]"
          >
            <Icon name="clock" size={18} />
          </span>
        )
      }
      name={owner.mine ? t("story.mine") : owner.name}
      text={<span className="truncate opacity-85">{what}</span>}
    />
  )
}

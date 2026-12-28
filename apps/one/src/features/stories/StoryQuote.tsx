// A reply or reaction to a story, quoted above the message: a thumbnail (photo, video still or a mini text card), the
// owner's name and "Story", or "Reacted ❤️ to the story". Once the story is gone: "This Story has ended", no picture.
// While it lives, tapping the quote opens it.
import { findStory, type Store } from "@nawah/client"
import { type StoryRef, storyOwnerKey } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { cn, Icon } from "../../ui/index.ts"
import { QuoteFrame } from "../conversation/message/Quote.tsx"
import { openStories, ownerView } from "./data.ts"
import { StoryPicture } from "./parts.tsx"

const IOS = process.env.ONE_PLATFORM === "ios"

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
      mine={mine ?? false}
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
      // Never cut on iOS, which takes Arabic with an emoji for wider than its box.
      text={<span className={cn(IOS ? "whitespace-nowrap" : "truncate", "opacity-85")}>{what}</span>}
    />
  )
}

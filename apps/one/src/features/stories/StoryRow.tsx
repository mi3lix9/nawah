// The Stories over the chat list, mine first, and the little stack they fold into beside the search once the list scrolls.
import { firstUnseenOwner, liveRing, ringState, rowRings, stackRings, storiesOn } from "@nawah/client"
import { storyOwnerKey } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, press, ScrollRow } from "../../ui/index.ts"
import { openComposer, openStories, ownerView, useNow } from "./data.ts"
import { OwnerAvatar, Ringed } from "./parts.tsx"

const SIZE = 58
/** The open row's height: ring, name, padding. The chat list folds the row only when it scrolls further than this. */
export const STORY_ROW_HEIGHT = 92

const firstName = (name: string) => name.split(" ")[0] ?? name

/** The photo and the name under it are one button. */
const item = cn("flex w-16 shrink-0 flex-col items-center gap-1 rounded-control pt-1 pb-1 text-label", press)

export const StoryRow = ({ folded }: { folded: boolean }) => {
  const { store } = useSessionState()
  const now = useNow()
  if (!storiesOn(store) || !store.me || folded) return null
  const rings = rowRings(store, now)
  const mine = liveRing(store.stories!.mine, now)
  const me = ownerView(store, store.me.person.id)
  return (
    <div className="flex shrink-0 pb-1">
      <ScrollRow role="list" aria-label={t("story.row")} className="gap-1 px-2">
        <div role="listitem">
          <button type="button" data-my-story="" className={item} onClick={() => openComposer()}>
            <span aria-hidden="true" className="relative flex">
              <Ringed tone={mine ? "seen" : null} size={SIZE} render={(s) => <OwnerAvatar owner={me} size={s} />} />
              <span className="absolute -end-0.5 -bottom-0.5 flex h-5.5 w-5.5 items-center justify-center rounded-pill border-2 border-bg bg-accent text-accent-ink">
                <Icon name="plus" size={14} />
              </span>
            </span>
            <span className="sr-only">{t("story.mine")}</span>
            <span aria-hidden="true" className="w-full truncate text-center font-medium text-ink">
              {t("story.mine")}
            </span>
          </button>
        </div>
        {rings.map((ring) => {
          const owner = ownerView(store, ring.owner)
          return (
            <div key={owner.key} role="listitem">
              <button type="button" className={item} onClick={() => openStories(owner.key)}>
                <span className="sr-only">{t(ring.unseen ? "story.openNew" : "story.open", { name: owner.name })}</span>
                <Ringed
                  tone={ringState(ring)}
                  size={SIZE}
                  square={owner.kind === "group"}
                  render={(s) => <OwnerAvatar owner={owner} size={s} />}
                />
                <span
                  aria-hidden="true"
                  dir="auto"
                  className={cn("w-full truncate text-center!", ring.unseen ? "font-semibold text-ink" : "text-muted")}
                >
                  {firstName(owner.name)}
                </span>
              </button>
            </div>
          )
        })}
      </ScrollRow>
    </div>
  )
}

/** The folded row: up to three rings over each other. It opens the first Story I haven't seen. */
export const StoryStack = ({ shown }: { shown: boolean }) => {
  const { store } = useSessionState()
  const now = useNow()
  const rings = stackRings(store, now)
  if (rings.length === 0 || !shown) return null
  const first = firstUnseenOwner(store, now)
  return (
    <button
      type="button"
      className={cn("flex min-h-hit min-w-hit shrink-0 items-center justify-center rounded-pill", press)}
      onClick={() => first && openStories(first)}
    >
      <span className="sr-only">{t("story.stack", { count: rings.length })}</span>
      {rings.map((ring, i) => {
        const owner = ownerView(store, ring.owner)
        return (
          <span
            key={storyOwnerKey(ring.owner)}
            aria-hidden="true"
            className={cn("relative rounded-pill bg-bg", i > 0 && "-ms-4")}
            style={{ zIndex: rings.length - i }}
          >
            <Ringed
              tone={ringState(ring)}
              size={30}
              square={owner.kind === "group"}
              render={(s) => <OwnerAvatar owner={owner} size={s} />}
            />
          </span>
        )
      })}
    </button>
  )
}

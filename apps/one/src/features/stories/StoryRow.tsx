// The story row above the folder tabs ("My story" first), and the stack of three rings it folds into beside the
// search pill once the chat list scrolls (Telegram's). Both open the viewer; "My story"'s + opens the composer.
import { firstUnseenOwner, liveRing, ringState, rowRings, stackRings, storiesOn } from "@nawah/client"
import { storyOwnerKey } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon } from "../../ui/index.ts"
import { openComposer, openStories, ownerView, useNow } from "./data.ts"
import { OwnerAvatar, Ringed } from "./parts.tsx"

const SIZE = 58
/** The open row's height: ring, label, padding. The chat list folds the row only when it scrolls further than this. */
export const STORY_ROW_HEIGHT = 92

const firstName = (name: string) => name.split(" ")[0] ?? name

export const StoryRow = ({ folded }: { folded: boolean }) => {
  const { store } = useSessionState()
  const now = useNow()
  if (!storiesOn(store) || !store.me) return null
  const rings = rowRings(store, now)
  const mine = liveRing(store.stories!.mine, now)
  const me = ownerView(store, store.me.person.id)
  return (
    <div
      aria-hidden={folded}
      inert={folded}
      className={cn(
        "grid shrink-0 transition-[grid-template-rows,opacity] duration-[var(--dur-2)] ease-[var(--ease-out)]",
        folded ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <ul
          aria-label={t("story.row")}
          className="no-scrollbar flex gap-3 overflow-x-auto px-3 pt-1 pb-2"
          style={{ scrollbarWidth: "none" }}
        >
          <li className="flex w-16 shrink-0 flex-col items-center gap-1">
            <span className="relative">
              <button
                type="button"
                className="relative rounded-pill"
                onClick={() => (mine ? openStories(me.key, { only: true }) : openComposer())}
              >
                <span className="sr-only">{mine ? t("story.openMine") : t("story.add")}</span>
                <Ringed tone={mine ? "unseen" : null} size={SIZE} render={(s) => <OwnerAvatar owner={me} size={s} />} />
              </button>
              <button
                type="button"
                aria-label={t("story.add")}
                onClick={() => openComposer()}
                className="absolute -end-3.5 -bottom-3.5 flex h-hit w-hit items-center justify-center rounded-pill"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-pill bg-accent text-accent-ink ring-2 ring-bg">
                  <Icon name="plus" size={13} />
                </span>
              </button>
            </span>
            <span className="w-full truncate text-center text-[11px] font-medium max-md:text-[12.5px]">
              {t("story.mine")}
            </span>
          </li>
          {rings.map((ring) => {
            const owner = ownerView(store, ring.owner)
            const tone = ringState(ring)
            return (
              <li key={owner.key} className="flex w-16 shrink-0 flex-col items-center gap-1">
                <button type="button" className="relative rounded-pill" onClick={() => openStories(owner.key)}>
                  <span className="sr-only">
                    {t(ring.unseen ? "story.openNew" : "story.open", { name: owner.name })}
                  </span>
                  <Ringed
                    tone={tone}
                    size={SIZE}
                    square={owner.kind === "group"}
                    render={(s) => <OwnerAvatar owner={owner} size={s} />}
                  />
                </button>
                <span
                  dir="auto"
                  className={cn(
                    "w-full truncate text-center text-[11px] max-md:text-[12.5px]",
                    ring.unseen ? "font-medium text-[var(--ink)]" : "text-[var(--muted)]",
                  )}
                >
                  {firstName(owner.name)}
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

/** The folded row: up to three overlapping rings. Tapping it opens the first unseen story. */
export const StoryStack = ({ shown }: { shown: boolean }) => {
  const { store } = useSessionState()
  const now = useNow()
  const rings = stackRings(store, now)
  if (rings.length === 0) return null
  const first = firstUnseenOwner(store, now)
  return (
    <button
      type="button"
      aria-label={t("story.stack", { count: rings.length })}
      aria-hidden={!shown}
      tabIndex={shown ? 0 : -1}
      onClick={() => first && openStories(first)}
      className={cn(
        "flex shrink-0 items-center rounded-full transition-[opacity,transform,width] duration-[var(--dur-2)] ease-[var(--ease-out)]",
        shown ? "scale-100 opacity-100" : "pointer-events-none w-0 scale-75 opacity-0",
      )}
    >
      {rings.map((ring, i) => {
        const owner = ownerView(store, ring.owner)
        return (
          <span
            key={storyOwnerKey(ring.owner)}
            className={cn("rounded-full bg-[var(--bg)]", i > 0 && "-ms-3")}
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

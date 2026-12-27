// Stories side by side, each with its day: my past ones, and those kept on a profile.
import { type Story, type StoryOwner, storyOwnerKey } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { useEffect, useState } from "react"
import { useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, press, Section } from "../../ui/index.ts"
import { openStories, ownerView } from "./data.ts"
import { StoryPicture } from "./parts.tsx"

const dayOf = (at: number) => new Date(at).toLocaleDateString(intlTag(), { day: "numeric", month: "short" })

/** A tap plays them from that one. */
export const StoryGrid = ({
  stories,
  ownerKey,
  label,
}: {
  stories: ReadonlyArray<Story>
  ownerKey: string
  label: string
}) => (
  <ul aria-label={label} className="m-0 grid list-none grid-cols-3 gap-1 p-0 md:grid-cols-4">
    {stories.map((s) => (
      <li key={s.id}>
        <button
          type="button"
          onClick={() => openStories(ownerKey, { storyId: s.id, only: true, stories })}
          className={cn("relative block aspect-3/4 w-full overflow-hidden rounded-control", press)}
        >
          <span className="sr-only">{t("story.one")} </span>
          <StoryPicture content={s.content} size="thumb" />
          <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-[color-mix(in_srgb,var(--stage)_70%,transparent)] to-transparent px-2 pt-5 pb-1.5 text-start text-meta font-semibold text-stage-ink">
            {dayOf(s.createdAt)}
          </span>
        </button>
      </li>
    ))}
  </ul>
)

/** Those the owner kept, newest first; nothing when there are none. */
export const ProfileStories = ({ owner }: { owner: StoryOwner }) => {
  const session = useSession()
  const { store } = useSessionState()
  const [stories, setStories] = useState<ReadonlyArray<Story>>([])
  const key = storyOwnerKey(owner)
  /** What is deleted or taken off while looking at one is gone after. */
  const looking = useUi((u) => u.storyViewer !== null)
  useEffect(() => {
    if (looking) return
    let live = true
    session.call("stories.profile", { owner, offset: 0, limit: 60 }).then(
      (s) => live && setStories(s),
      () => {},
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by the owner's key
  }, [session, key, looking])
  if (stories.length === 0) return null
  return (
    <Section title={t(key === store.me?.person.id ? "sto.profile" : "prof.onProfile")}>
      <StoryGrid stories={stories} ownerKey={key} label={ownerView(store, owner).name} />
    </Section>
  )
}

// Settings › Stories: Turn off stories, my Close friends list, the owners whose stories I hid, and the Archive (my
// expired stories). Also the "Stories" strip of a profile: an owner's kept stories.
import type { Story, StoryOwner } from "@nawah/contracts"
import { storyOwnerKey } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { useEffect, useState, useSyncExternalStore } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Empty, Row, RowGroup, Section, Sheet } from "../../ui/index.ts"
import { useLoad } from "../settings/load.ts"
import { NotSaved, Page, useOffline } from "../settings/pieces.tsx"
import { useSaves } from "../settings/save.ts"
import { openStories, ownerView, storyActions } from "./data.ts"
import { OwnerAvatar, StoryPicture } from "./parts.tsx"
import { PeoplePicker } from "./StoryComposer.tsx"

const PAGE = 60

const dayLabel = (at: number) => new Date(at).toLocaleDateString(intlTag(), { day: "numeric", month: "short" })

/** Thumbnails in a 9:16 grid; a tap plays them from that one. */
const StoryGrid = ({
  stories,
  ownerKey,
  label,
}: {
  stories: ReadonlyArray<Story>
  ownerKey: string
  label: string
}) => (
  <ul aria-label={label} className="m-0 grid list-none grid-cols-3 gap-2 p-0 md:grid-cols-5">
    {stories.map((s) => (
      <li key={s.id}>
        <button
          type="button"
          onClick={() => openStories(ownerKey, { storyId: s.id, only: true, stories })}
          className="relative block aspect-[9/16] w-full overflow-hidden rounded-control"
        >
          <span className="sr-only">{t("story.of", { name: label, time: dayLabel(s.createdAt) })}</span>
          <span aria-hidden="true" className="block h-full w-full">
            <StoryPicture content={s.content} size="thumb" />
          </span>
          <span
            aria-hidden="true"
            className="absolute start-1.5 top-1.5 rounded-tight bg-scrim px-1.5 py-0.5 text-tiny font-medium text-on-color"
          >
            {dayLabel(s.createdAt)}
          </span>
        </button>
      </li>
    ))}
  </ul>
)

/** My stories that have ended. */
const NONE: ReadonlyArray<Story> = []
const archives = new WeakMap<Session, ReadonlyArray<Story>>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
const loadArchive = async (session: Session) => {
  archives.set(session, await session.call("stories.archive", { offset: 0, limit: PAGE }))
  for (const l of listeners) l()
}

export const StoriesPage = () => {
  const session = useSession()
  const { store } = useSessionState()
  const offline = useOffline()
  const actions = storyActions(session)
  const { save, row } = useSaves()
  const { state, retry } = useLoad("stories.archive", loadArchive)
  const stories = useSyncExternalStore(subscribe, () => archives.get(session) ?? NONE)
  const [open, setOpen] = useState(false)
  const settings = store.stories?.settings
  const title = t("story.settingsTitle")
  if (!settings || !store.me)
    return (
      <Page title={title} root state={store.stories === null ? "ready" : "loading"}>
        <Empty icon="camera" title={t("story.unavailable")} />
      </Page>
    )
  return (
    <Page title={title} root state={state} onRetry={retry}>
      <Section hint={t("story.offAbout")}>
        <RowGroup>
          <Row
            icon="camera"
            label={title}
            on={settings.enabled}
            disabled={offline}
            onToggle={(on) => void save("on", () => actions.setEnabled(on))}
            {...row("on")}
          />
        </RowGroup>
      </Section>
      <Section title={t("story.audienceTitle")} hint={t("story.closeAbout")}>
        <RowGroup>
          <Row
            icon="star"
            label={t("story.audience.closeFriends")}
            value={t("story.people", { count: settings.closeFriends.length })}
            disabled={offline}
            onClick={() => setOpen(true)}
            {...row("friends")}
          />
        </RowGroup>
      </Section>
      <Section title={t("story.hiddenTitle")} hint={t("story.hiddenAbout")}>
        <RowGroup>
          {settings.hidden.length === 0 ? (
            <Row icon="eye" label={t("story.hiddenNone")} />
          ) : (
            settings.hidden.map((owner) => {
              const view = ownerView(store, owner)
              return (
                <Row
                  key={storyOwnerKey(owner)}
                  lead={<OwnerAvatar owner={view} size={36} />}
                  label={<bdi>{view.name}</bdi>}
                  end={
                    <Button
                      aria-label={`${t("story.show")}: ${view.name}`}
                      disabled={offline}
                      onClick={() => void save("hidden", () => actions.hide(owner, false))}
                    >
                      {t("story.show")}
                    </Button>
                  }
                />
              )
            })
          )}
        </RowGroup>
        <NotSaved {...row("hidden")} />
      </Section>
      <Section title={t("story.archive")} hint={t("story.archiveAbout")}>
        {stories.length === 0 ? (
          <RowGroup>
            <Row icon="archive" label={t("story.archiveEmpty")} />
          </RowGroup>
        ) : (
          <StoryGrid stories={stories} ownerKey={store.me.person.id} label={t("story.archive")} />
        )}
      </Section>
      <Sheet
        open={open}
        onCancel={() => setOpen(false)}
        label={t("story.audience.closeFriends")}
        title={t("story.audience.closeFriends")}
        className="md:max-w-110"
      >
        <div className="px-3 pb-3">
          <PeoplePicker
            value={settings.closeFriends}
            onChange={(ids) => void save("friends", () => actions.setCloseFriends(ids))}
          />
        </div>
      </Sheet>
    </Page>
  )
}

/** A profile's "Stories": the owner's kept stories, newest first; nothing when there are none. */
export const ProfileStories = ({ owner }: { owner: StoryOwner }) => {
  const session = useSession()
  const { store } = useSessionState()
  const [stories, setStories] = useState<ReadonlyArray<Story>>([])
  const key = storyOwnerKey(owner)
  useEffect(() => {
    let live = true
    session
      .call("stories.profile", { owner, offset: 0, limit: PAGE })
      .then((s) => live && setStories(s))
      .catch(() => {})
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by owner key
  }, [session, key])
  if (stories.length === 0) return null
  return (
    <section aria-label={t("story.profileTitle")} className="flex flex-col gap-2">
      <h3 className="m-0 px-1 text-meta font-semibold text-muted">{t("story.profileTitle")}</h3>
      <StoryGrid stories={stories} ownerKey={key} label={ownerView(store, owner).name} />
    </section>
  )
}

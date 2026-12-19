// Settings › Stories: Turn off stories, my Close friends list, the owners whose stories I hid, and the Archive (my
// expired stories). Also the "Stories" strip of a profile: an owner's kept stories.
import type { Story, StoryOwner } from "@nawah/contracts"
import { storyOwnerKey } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, IconButton, Sheet, Switch, useToast } from "../../ui/index.ts"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { openStories, ownerView, storyActions } from "./data.ts"
import { OwnerAvatar, StoryPicture } from "./parts.tsx"
import { PeoplePicker } from "./StoryComposer.tsx"

const PAGE = 60

const dayLabel = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })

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
  <ul aria-label={label} className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
    {stories.map((s) => (
      <li key={s.id}>
        <button
          type="button"
          aria-label={t("story.of", { name: label, time: dayLabel(s.createdAt) })}
          onClick={() => openStories(ownerKey, { storyId: s.id, only: true, stories })}
          className="relative block aspect-[9/16] w-full overflow-hidden rounded-lg"
        >
          <StoryPicture content={s.content} size="thumb" />
          <span className="absolute start-1.5 top-1.5 rounded-md bg-black/45 px-1.5 py-0.5 text-[11px] font-medium text-white">
            {dayLabel(s.createdAt)}
          </span>
        </button>
      </li>
    ))}
  </ul>
)

export const StoriesPage = () => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const actions = storyActions(session)
  const [closeOpen, setCloseOpen] = useState(false)
  const [archive, setArchive] = useState<ReadonlyArray<Story> | null>(null)
  useEffect(() => {
    let live = true
    session
      .call("stories.archive", { offset: 0, limit: PAGE })
      .then((a) => live && setArchive(a))
      .catch(() => live && setArchive([]))
    return () => {
      live = false
    }
  }, [session])
  const settings = store.stories?.settings
  if (!settings || !store.me)
    return (
      <p className="text-sm text-[var(--muted)]">
        {store.stories === null ? t("story.unavailable") : t("common.loading")}
      </p>
    )
  const fail = (e: Error) => toast(e.message)
  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup hint={t("story.turnOffAbout")}>
        <SettingsRow
          label={t("story.turnOff")}
          icon="eye"
          trailing={
            <Switch
              checked={!settings.enabled}
              onCheckedChange={(off) => void actions.setEnabled(!off).catch(fail)}
              label={t("story.turnOff")}
            />
          }
        />
      </SettingsGroup>
      <SettingsGroup title={t("story.audienceTitle")} hint={t("story.closeAbout")}>
        <SettingsRow
          label={t("story.audience.closeFriends")}
          lead={
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#16a34a] text-white">
              ★
            </span>
          }
          sub={t("story.people", { count: settings.closeFriends.length })}
          chevron="always"
          onClick={() => setCloseOpen(true)}
        />
      </SettingsGroup>
      <SettingsGroup title={t("story.hiddenTitle")} hint={t("story.hiddenAbout")}>
        {settings.hidden.length === 0 ? (
          <li className="px-3.5 py-3 text-sm text-[var(--muted)]">{t("story.hiddenNone")}</li>
        ) : (
          settings.hidden.map((owner) => <HiddenRow key={storyOwnerKey(owner)} owner={owner} />)
        )}
      </SettingsGroup>
      <section aria-label={t("story.archive")}>
        <h3 className="px-1 pb-1 text-[13px] font-medium text-[var(--muted)]">{t("story.archive")}</h3>
        <p className="px-1 pb-3 text-xs text-[var(--muted)]">{t("story.archiveAbout")}</p>
        {archive === null ? (
          <p className="px-1 text-sm text-[var(--muted)]">{t("common.loading")}</p>
        ) : archive.length === 0 ? (
          <p className="px-1 text-sm text-[var(--muted)]">{t("story.archiveEmpty")}</p>
        ) : (
          <StoryGrid stories={archive} ownerKey={store.me.person.id} label={t("story.archive")} />
        )}
      </section>
      <Sheet label={t("story.audience.closeFriends")} open={closeOpen} onCancel={() => setCloseOpen(false)}>
        <header className="flex items-center justify-between border-b border-[var(--rule)] px-5 py-3">
          <h2 className="text-lg font-semibold">{t("story.audience.closeFriends")}</h2>
          <IconButton label={t("common.close")} icon="close" onClick={() => setCloseOpen(false)} />
        </header>
        <div className="p-4">
          <PeoplePicker
            value={settings.closeFriends}
            onChange={(ids) => void actions.setCloseFriends(ids).catch(fail)}
          />
        </div>
      </Sheet>
    </div>
  )
}

const HiddenRow = ({ owner }: { owner: StoryOwner }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const view = ownerView(store, owner)
  return (
    <SettingsRow
      label={view.name}
      lead={<OwnerAvatar owner={view} size={32} />}
      trailing={
        <Button
          className="h-8"
          onClick={() =>
            void storyActions(session)
              .hide(owner, false)
              .catch((e: Error) => toast(e.message))
          }
        >
          {t("story.show")}
        </Button>
      }
    />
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
      <h3 className="px-1 text-[13px] font-medium text-[var(--muted)]">{t("story.profileTitle")}</h3>
      <StoryGrid stories={stories} ownerKey={key} label={ownerView(store, owner).name} />
    </section>
  )
}

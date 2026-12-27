// Settings › Stories: Turn off stories, my Close friends list, the owners whose stories I hid, and the Archive (my
// expired stories).
import type { Story, StoryOwner } from "@nawah/contracts"
import { storyOwnerKey } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, IconButton, Sheet, Switch, useToast } from "../../ui/index.ts"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { setCloseFriend } from "./closeFriends.ts"
import { ownerView, storyActions } from "./data.ts"
import { OwnerAvatar } from "./parts.tsx"
import { PeoplePicker } from "./pickers.tsx"
import { StoryGrid } from "./StoryGrid.tsx"

const PAGE = 60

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
            onTick={(id, on) => void setCloseFriend(session, id, on).catch(fail)}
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

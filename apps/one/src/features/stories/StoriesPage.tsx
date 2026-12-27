// Settings › Stories: Turn off stories, my Close friends list, the owners whose stories I hid, and the Archive (my
// expired stories).
import type { Story } from "@nawah/contracts"
import { storyOwnerKey } from "@nawah/contracts"
import { useState, useSyncExternalStore } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Empty, Row, RowGroup, Section, Sheet } from "../../ui/index.ts"
import { useLoad } from "../settings/load.ts"
import { NotSaved, Page, useOffline } from "../settings/pieces.tsx"
import { useSaves } from "../settings/save.ts"
import { setCloseFriend } from "./closeFriends.ts"
import { ownerView, storyActions } from "./data.ts"
import { OwnerAvatar } from "./parts.tsx"
import { PeoplePicker } from "./pickers.tsx"
import { StoryGrid } from "./StoryGrid.tsx"

const PAGE = 60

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
            onTick={(id, on) => void save("friends", () => setCloseFriend(session, id, on))}
          />
        </div>
      </Sheet>
    </Page>
  )
}

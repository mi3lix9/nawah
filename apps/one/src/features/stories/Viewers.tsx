// Who viewed my Story, and what they answered with.
import { directory, storyTimeLeft, whoOf } from "@nawah/client"
import type { Story, StoryViewer } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Failed, Row, RowGroup, Sheet, SkeletonRows } from "../../ui/index.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { loadGroupPeople, storyAgo, useNow } from "./data.ts"

const PAGE = 50

export const Viewers = ({ story, open, onClose }: { story: Story; open: boolean; onClose: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const now = useNow()
  const [list, setList] = useState<ReadonlyArray<StoryViewer> | null | "failed">(null)
  const [more, setMore] = useState(false)
  const load = (offset: number) =>
    session.call("stories.viewers", { storyId: story.id, offset, limit: PAGE }).then((page) => {
      setMore(page.length >= PAGE)
      loadGroupPeople(
        session,
        session.getState().store,
        page.map((x) => x.personId),
      )
      return page
    })
  const first = () =>
    void load(0).then(
      (page) => setList(page),
      () => setList("failed"),
    )
  useEffect(() => {
    if (open) first()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, story.id, story.viewCount])
  const { hours } = storyTimeLeft(story, now)
  const dir = directory(store)
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("story.viewersTitle")}
      title={t("story.viewersTitle")}
      className="md:max-w-110"
    >
      <div className="flex min-h-60 flex-auto flex-col gap-2 px-3 pb-3">
        <p className="m-0 px-3 text-sub text-ink-2">
          {t("sto.seenBy", { count: story.viewCount })}
          {story.expiresAt > now ? ` · ${hours ? t("sto.left", { count: hours }) : t("sto.leftSoon")}` : ""}
        </p>
        {list === null ? (
          <SkeletonRows rows={3} />
        ) : list === "failed" ? (
          <Failed onRetry={first} />
        ) : list.length === 0 ? (
          <Empty icon="eye" title={t("story.noViews")} />
        ) : (
          <RowGroup className="bg-field">
            {(list as ReadonlyArray<StoryViewer>).map((v) => {
              const who = whoOf(dir, v.personId)
              return (
                <Row
                  key={v.personId}
                  lead={<WhoAvatar who={who} size={36} />}
                  label={<bdi>{who.name}</bdi>}
                  sub={storyAgo(v.viewedAt, now)}
                  value={v.reaction ? <span className="color-emoji text-title">{v.reaction}</span> : undefined}
                />
              )
            })}
          </RowGroup>
        )}
        {more && Array.isArray(list) ? (
          <Button
            className="self-center"
            onClick={() =>
              void load(list.length).then(
                (page) => setList([...list, ...page]),
                () => {},
              )
            }
          >
            {t("ch.moreSubs")}
          </Button>
        ) : null}
      </div>
    </Sheet>
  )
}

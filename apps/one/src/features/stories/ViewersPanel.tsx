// My story: who viewed it (newest first, with their reactions), and its actions: Share, Keep on profile, Delete.
import { directory, storyTimeLeft, whoOf } from "@nawah/client"
import type { Story, StoryViewer } from "@nawah/contracts"
import { One } from "one"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, Icon, type IconName, useToast } from "../../ui/index.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { loadGroupPeople, type OwnerView, storyActions, storyAgo, useNow } from "./data.ts"
import { StoryPicture } from "./parts.tsx"

const PAGE = 50

/** The words of a story for Share: its caption, or a text card's text. */
const wordsOf = (s: Story) => s.caption || (s.content._tag === "text" ? s.content.text : "")

export const ViewersPanel = ({ story, onDelete }: { story: Story; owner: OwnerView; onDelete: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const now = useNow()
  const actions = storyActions(session)
  const [viewers, setViewers] = useState<ReadonlyArray<StoryViewer> | null>(null)
  useEffect(() => {
    let live = true
    session
      .call("stories.viewers", { storyId: story.id, offset: 0, limit: PAGE })
      .then((v) => {
        if (!live) return
        setViewers(v)
        loadGroupPeople(
          session,
          session.getState().store,
          v.map((x) => x.personId),
        )
      })
      .catch(() => live && setViewers([]))
    return () => {
      live = false
    }
  }, [session, story.id, story.viewCount])
  const dir = directory(store)
  const left = storyTimeLeft(story, now)
  const share = () => {
    const text = wordsOf(story)
    const nav =
      typeof navigator === "undefined" ? undefined : (navigator as { share?: (d: { text: string }) => Promise<void> })
    if (nav?.share) void nav.share({ text }).catch(() => {})
    else void One.Clipboard.setString(text).then((ok) => toast(ok ? t("common.copied") : t("copyFailed")))
  }
  const action = (icon: IconName, label: string, onClick: () => void, danger = false) => (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "flex h-11 w-full items-center gap-3 rounded-lg px-2 text-start text-sm font-medium hover:bg-[var(--hover)]",
          danger && "text-[var(--danger)]",
        )}
      >
        <Icon name={icon} size={18} />
        {label}
      </button>
    </li>
  )
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 px-1">
        <span className="h-14 w-10 shrink-0 overflow-hidden rounded-md">
          <StoryPicture content={story.content} size="mini" />
        </span>
        <div className="min-w-0 flex-1">
          <p dir="auto" className="truncate text-sm font-semibold">
            {wordsOf(story) || t("story.one")}
          </p>
          <p className="text-xs text-[var(--muted)]">
            {t("story.postedLeft", { ago: storyAgo(story.createdAt, now), hours: left.hours })}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 px-1">
        <span className="flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 text-sm font-medium text-[var(--accent)]">
          <Icon name="eye" size={15} />
          {t("story.views", { count: story.viewCount })}
        </span>
        <span className="flex h-8 items-center gap-1.5 rounded-full bg-[var(--surface-2)] px-3 text-sm">
          <Icon name="heart" size={15} className="text-[#e11d48]" />
          {story.reactionCount}
        </span>
      </div>
      {viewers === null ? (
        <p className="px-2 py-4 text-sm text-[var(--muted)]">{t("common.loading")}</p>
      ) : viewers.length === 0 ? (
        <p className="px-2 py-4 text-sm text-[var(--muted)]">{t("story.noViews")}</p>
      ) : (
        <ul aria-label={t("story.viewersTitle")} className="flex flex-col">
          {viewers.map((v) => {
            const who = whoOf(dir, v.personId)
            return (
              <li key={v.personId} className="flex items-center gap-3 rounded-lg px-2 py-1.5">
                <WhoAvatar who={who} size={36} />
                <div className="min-w-0 flex-1">
                  <div dir="auto" className="truncate text-sm font-medium">
                    {who.name}
                  </div>
                  <div className="text-xs text-[var(--muted)]">{storyAgo(v.viewedAt, now)}</div>
                </div>
                {v.reaction ? <span className="text-xl leading-none">{v.reaction}</span> : null}
              </li>
            )
          })}
        </ul>
      )}
      <ul className="flex flex-col border-t border-[var(--rule)] pt-2">
        {action("share", t("story.share"), share)}
        {action(
          "pin",
          t(story.keepOnProfile ? "story.unkeep" : "story.keep"),
          () =>
            void actions
              .keep(story, !story.keepOnProfile)
              .then(() => toast(t(story.keepOnProfile ? "story.unkept" : "story.kept")))
              .catch((e: Error) => toast(e.message)),
        )}
        {action("trash", t("story.delete"), onDelete, true)}
      </ul>
    </div>
  )
}

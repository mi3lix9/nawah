// My story: make one, see what shows now, one for a Group I run, my past ones.
import { liveRing, storyTimeLeft } from "@nawah/client"
import { navigate, pastStoriesHref } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, IconButton, Row, RowGroup, Section, Sheet, useToast } from "../../ui/index.ts"
import { word } from "../../ui/words.ts"
import { pickGallery, takePhoto } from "../conversation/attach/pick.ts"
import type { Picked } from "../conversation/attach/picked.ts"
import { useAllRooms } from "../shell/Places.tsx"
import { GroupAvatar } from "../shell/avatars.tsx"
import { openComposer, openStories, startStory, useNow } from "./data.ts"
import { StoryPicture } from "./parts.tsx"
import { discard, type Draft, retryStory, useUnsent } from "./unsent.ts"
import { storyBackground } from "@nawah/ui/stories"

const Thumb = ({ draft }: { draft: Draft }) =>
  draft._tag === "text" ? (
    <span className="h-15 w-11 shrink-0 rounded-control" style={{ background: storyBackground(draft.background) }} />
  ) : (
    <span className="h-15 w-11 shrink-0 overflow-hidden rounded-control bg-stage">
      {draft.file.kind === "video" ? null : <img src={draft.file.uri} alt="" className="h-full w-full object-cover" />}
    </span>
  )

export const MyStory = ({ open, onClose, groupId }: { open: boolean; onClose: () => void; groupId: string | null }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const now = useNow()
  // Which Groups I run is only known once they are loaded.
  useAllRooms(open && groupId === null)
  // Mine shows a Group's too: a Group I run may be the only one.
  const unsent = useUnsent().filter((x) => groupId === null || x.groupId === groupId)
  const groups = store.home.flatMap((r) => (r.type === "group" ? [r.group] : []))
  const group = groupId ? (groups.find((g) => g.id === groupId) ?? store.groups[groupId]?.group) : null
  const mine = group ? null : liveRing(store.stories?.mine, now)
  // Only a loaded Group says whether I run it; the one opened from its settings always does.
  const run = groupId ? [] : groups.filter((g) => ["owner", "admin"].includes(store.groups[g.id]?.me.role ?? ""))
  const title = group ? t("sto.newFor", { name: iso(group.name) }) : t("story.mine")
  const from = (work: Promise<Picked | null | undefined>) =>
    void work.then(
      (file) => file && startStory(groupId, file),
      (e: Error) => toast(e.message),
    )
  return (
    <Sheet open={open} onCancel={onClose} label={title} title={title} className="md:max-w-110">
      <div className="flex flex-col gap-2 px-3 pb-3 [--bubble:var(--field)]">
        <p className="m-0 px-3 pb-1 text-sub text-ink-2">{t(group ? "sto.everyMember" : "sto.mineLead")}</p>
        <RowGroup>
          <Row icon="image" label={t("sto.media")} onClick={() => from(pickGallery(1).then((x) => x[0]))} />
          <Row
            icon="camera"
            label={t("sto.camera")}
            onClick={() =>
              void takePhoto().then(
                (file) => (file === "off" ? toast(t("sto.noCamera")) : file ? startStory(groupId, file) : undefined),
                () => toast(t("sto.noCamera")),
              )
            }
          />
          <Row icon="type" label={t("sto.text")} onClick={() => startStory(groupId, null)} />
        </RowGroup>
        {unsent.map((x) => (
          <div key={x.id} data-unsent="" className="flex items-center gap-3 px-2 py-1">
            <Thumb draft={x.draft} />
            <span className="flex min-w-0 flex-1 flex-col">
              <b className="text-name font-semibold">{t("sto.notPosted")}</b>
              <span dir="auto" className="block truncate text-sub">
                {x.draft._tag === "text" ? x.draft.text : x.caption}
              </span>
              {x.groupId && !groupId ? (
                <bdi className="truncate text-sub">{groups.find((g) => g.id === x.groupId)?.name}</bdi>
              ) : null}
              <span className="text-meta text-muted">{t("sto.safe")}</span>
            </span>
            <Button
              variant="main"
              busy={x.sending}
              onClick={() =>
                void retryStory(session, x.id).then(
                  (posted) => posted && toast(t("story.posted")),
                  (e: Error) => toast(e.message),
                )
              }
            >
              {word("tryAgain")}
            </Button>
            <IconButton
              label={t("sto.discard")}
              icon="trash"
              changes
              disabled={x.sending}
              onClick={() => discard(x.id)}
            />
          </div>
        ))}
        {mine && store.me ? (
          <Section title={t("sto.now")}>
            <RowGroup>
              {[...mine.stories].reverse().map((s) => {
                const { hours } = storyTimeLeft(s, now)
                const words = s.caption || (s.content._tag === "text" ? s.content.text : t("story.one"))
                return (
                  <Row
                    key={s.id}
                    lead={
                      <span className="h-15 w-11 shrink-0 overflow-hidden rounded-control">
                        <StoryPicture content={s.content} size="mini" />
                      </span>
                    }
                    label={
                      <span dir="auto" className="line-clamp-1 font-semibold">
                        {words}
                      </span>
                    }
                    sub={`${t("sto.seenBy", { count: s.viewCount })} · ${hours ? t("sto.left", { count: hours }) : t("sto.leftSoon")}`}
                    flat
                    onClick={() => {
                      onClose()
                      openStories(store.me!.person.id, { storyId: s.id, only: true })
                    }}
                  />
                )
              })}
            </RowGroup>
          </Section>
        ) : null}
        {run.length ? (
          <Section title={t("sto.forGroup")}>
            <RowGroup>
              {run.map((g) => (
                <Row
                  key={g.id}
                  lead={<GroupAvatar group={g} size={36} />}
                  label={<bdi>{g.name}</bdi>}
                  sub={t("sto.everyMember")}
                  onClick={() => openComposer(g.id)}
                />
              ))}
            </RowGroup>
          </Section>
        ) : null}
        {groupId ? null : (
          <RowGroup>
            <Row
              icon="clock"
              label={t("sto.past")}
              onClick={() => {
                onClose()
                void navigate(pastStoriesHref)
              }}
            />
          </RowGroup>
        )}
      </div>
    </Sheet>
  )
}

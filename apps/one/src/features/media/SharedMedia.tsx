// What a chat holds: its photos and videos, files, links and voice messages, newest first. For a person's chat, a Group's Room,
// any conversation; it fills the box it is given.
import { directory, isCovered, isFromBlocked, whoOf } from "@nawah/client"
import { formatDuration, type Message, type SharedKind } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { boxOf } from "../../motion/index.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  cn,
  Empty,
  Failed,
  Icon,
  type IconName,
  Note,
  PageList,
  press,
  Segmented,
  Skeleton,
  SkeletonRows,
} from "../../ui/index.ts"
import { word } from "../../ui/words.ts"
import { pressRow, ringInside } from "../../ui/press.ts"
import { useMessageActions } from "../conversation/message/actions.ts"
import { MessageContent } from "../conversation/message/Content.tsx"
import { openUrl } from "../conversation/message/open"
import { roomOf, TalkWidth } from "../conversation/message/room.ts"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { VideoThumb } from "../conversation/message/Video"
import { Viewer } from "../conversation/message/Viewer.tsx"
import { useWidth } from "../conversation/useHeight.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { type SharedPhoto, sharedRows, type SharedRow } from "./shared.ts"

const PAGE = 60
const KINDS: ReadonlyArray<SharedKind> = ["photos", "files", "links", "voice"]
const icons: Readonly<Record<SharedKind, IconName>> = { photos: "image", files: "file", links: "link", voice: "mic" }
/** Photos side by side. */
const ACROSS = 3

type State = "loading" | "ready" | "failed" | "moreFailed"

const useShared = (conversationId: string, kind: SharedKind) => {
  const session = useSession()
  const [list, setList] = useState<ReadonlyArray<Message>>([])
  const [state, setState] = useState<State>("loading")
  const more = useRef(true)
  const asked = useRef(0)
  const load = (from: ReadonlyArray<Message>) => {
    const turn = ++asked.current
    setState("loading")
    session
      .call("messages.shared", {
        conversationId: conversationId as never,
        kind,
        beforeSeq: from.at(-1)?.seq ?? null,
        limit: PAGE,
      })
      .then(
        (page) => {
          if (turn !== asked.current) return
          more.current = page.length >= PAGE
          setList([...from, ...page])
          setState("ready")
        },
        () => turn === asked.current && setState(from.length ? "moreFailed" : "failed"),
      )
  }
  useEffect(() => {
    setList([])
    load([])
    return () => void asked.current++
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, conversationId, kind])
  const { store } = useSessionState()
  // Not of people I blocked, nor of a request before I accept it.
  const shown = useMemo(
    () => list.filter((m) => !isFromBlocked(store, m) && !isCovered(store, m)),
    [list, store.blocked, store.conversations],
  )
  return {
    list: shown,
    state,
    changed: (m: Message) => setList((all) => all.map((x) => (x.id === m.id ? m : x))),
    again: () => load(list),
    next: () => more.current && state === "ready" && load(list),
  }
}

const monthName = (at: number) =>
  new Date(at).toLocaleDateString(intlTag(), {
    month: "long",
    ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  })
const dayName = (at: number) => new Date(at).toLocaleDateString(intlTag(), { day: "numeric", month: "long" })

const Photo = ({
  media,
  label,
  place,
  onOpen,
}: SharedPhoto & { label: string; place: (el: Element | null) => void; onOpen: () => void }) => {
  const url = useMediaUrl(media.id)
  return (
    <button
      ref={place as never}
      type="button"
      className={cn("relative block aspect-square min-w-0 flex-1 overflow-hidden rounded-tight bg-field", press)}
      onClick={onOpen}
    >
      <span className="sr-only">{label} </span>
      {media.kind === "video" ? (
        <VideoThumb url={url} />
      ) : url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : null}
      {media.kind === "video" ? (
        <span className="absolute start-1.5 bottom-1.5 flex items-center gap-1 rounded-pill bg-[color-mix(in_srgb,var(--stage)_70%,transparent)] px-2 text-tiny font-semibold text-stage-ink tabular-nums">
          <Icon name="play" size={12} />
          {media.durationMs === null ? null : formatDuration(media.durationMs)}
        </span>
      ) : null}
    </button>
  )
}

const LinkRow = ({ m, url }: { m: Message; url: string }) => {
  const preview = m.linkPreview?.url === url ? m.linkPreview : null
  const picture = useMediaUrl(preview?.image?.id ?? null)
  const site = preview?.siteName ?? url.replace(/^https?:\/\/(www\.)?/, "").split(/[/?#]/)[0]!
  return (
    <button
      type="button"
      className={cn(
        "flex min-h-row w-full items-center gap-3 rounded-control px-2 py-1.5 text-start",
        pressRow,
        ringInside,
      )}
      onClick={() => void openUrl(url)}
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-control bg-field text-ink-2">
        {picture ? <img src={picture} alt="" className="h-full w-full object-cover" /> : <Icon name="link" size={22} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="line-clamp-2 text-name leading-snug font-medium wrap-anywhere">
          {preview?.title ?? url}
        </span>
        <span className="w-full truncate text-meta text-muted">{iso(site)}</span>
      </span>
    </button>
  )
}

export const SharedMedia = ({ conversationId }: { conversationId: string }) => {
  const { store, connection } = useSessionState()
  const act = useMessageActions()
  const [kind, setKind] = useState<SharedKind>("photos")
  const [width, box] = useWidth()
  const { list: all, state, again, next, changed } = useShared(conversationId, kind)
  // Deleted from the viewer, or anywhere: it isn't shared any more.
  const gone = useUi((u) => u.goneIds)
  const list = useMemo(() => all.filter((m) => m.deletedAt === null && !gone.includes(m.id)), [all, gone])
  const places = useRef(new Map<SharedPhoto, Element>())
  const [open, setOpen] = useState<number | null>(null)
  const rows = useMemo(() => sharedRows(kind, list, ACROSS, Date.now()), [kind, list])
  const photos = useMemo(() => rows.flatMap((r) => (r._tag === "photos" ? r.photos : [])), [rows])
  const dir = directory(store)
  const who = (m: Message) => whoOf(dir, m.authorId)

  const draw = (r: SharedRow): ReactNode => {
    switch (r._tag) {
      case "heading":
        return (
          <h2 className="m-0 px-3 pt-4 pb-1.5 text-meta font-semibold text-muted">
            {r.at === null ? t("media.thisWeek") : monthName(r.at)}
          </h2>
        )
      case "photos":
        return (
          <div className="flex gap-0.5 px-3 pb-0.5">
            {r.photos.map((p) => (
              <Photo
                key={p.media.id}
                {...p}
                label={t(p.media.kind === "video" ? "media.videoOf" : "media.photoOf", {
                  name: who(p.m).name,
                  day: dayName(p.m.createdAt),
                })}
                place={(el) => {
                  if (el) places.current.set(p, el)
                  else places.current.delete(p)
                }}
                onOpen={() => setOpen(photos.indexOf(p))}
              />
            ))}
            {/* The last line keeps the size of the others. */}
            {Array.from({ length: ACROSS - r.photos.length }, (_, i) => (
              <span key={i} className="min-w-0 flex-1" />
            ))}
          </div>
        )
      case "link":
        return (
          <div className="px-1">
            <LinkRow m={r.m} url={r.url} />
          </div>
        )
      case "message":
        return (
          <div data-shared={r.m.id} className="flex items-center gap-3 px-3 py-1.5">
            {kind === "voice" ? <WhoAvatar who={who(r.m)} size={32} alt={who(r.m).name} /> : null}
            <div className="min-w-0 flex-1">
              {r.m.content ? (
                // The row's own padding, and who spoke.
                <TalkWidth value={width === null ? null : roomOf(width - 24 - (kind === "voice" ? 44 : 0))}>
                  <MessageContent m={r.m} content={r.m.content} act={act} mine={false} />
                </TalkWidth>
              ) : null}
            </div>
          </div>
        )
    }
  }
  return (
    <div ref={box} data-shared-media="" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3 pb-1">
        <Segmented
          tabs
          label={t("media.kinds")}
          value={kind}
          onPick={setKind}
          options={KINDS.map((k) => ({ value: k, label: t(`media.${k}`) }))}
        />
      </div>
      <div role="tabpanel" aria-label={t(`media.${kind}`)} className="flex min-h-0 flex-1 flex-col">
        {connection === "offline" ? <Note className="mx-3 mt-2">{t("con.offlineTitle")}</Note> : null}
        {list.length === 0 && state === "loading" ? (
          kind === "photos" ? (
            <div role="status" aria-label={t("common.loading")} className="grid grid-cols-3 gap-0.5 p-3">
              {Array.from({ length: 9 }, (_, i) => (
                <Skeleton key={i} className="aspect-square" />
              ))}
            </div>
          ) : (
            <SkeletonRows rows={5} photo />
          )
        ) : list.length === 0 && state === "failed" ? (
          <Failed title={t("media.sharedFailed")} onRetry={again} />
        ) : rows.length === 0 ? (
          <Empty icon={icons[kind]} title={t(`media.none.${kind}`)} text={t(`media.noneText.${kind}`)} />
        ) : (
          <PageList
            key={kind}
            items={rows}
            itemKey={(r) => r.key}
            renderItem={draw}
            estimatedRowHeight={kind === "photos" ? 116 : 64}
            overscan={4}
            onEndReached={next}
            end={
              <div className="flex justify-center p-4 text-meta text-muted">
                {state === "moreFailed" ? (
                  <Button onClick={again}>{word("tryAgain")}</Button>
                ) : state === "loading" ? (
                  <span role="status">{t("common.loading")}</span>
                ) : null}
              </div>
            }
          />
        )}
      </div>
      {open === null || photos.length === 0 ? null : (
        <Viewer
          photos={photos}
          start={open}
          from={(i) => {
            const el = photos[i] && places.current.get(photos[i])
            return el ? boxOf(el) : null
          }}
          act={act}
          onChanged={changed}
          onAt={() => {}}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  )
}

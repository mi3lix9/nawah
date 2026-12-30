// Watching Stories, one after another. Its buttons do everything; a finger may also tap the sides, hold to pause, drag down to
// close and sideways to the next person; the keyboard has the arrows and Space (./keys.web.ts).
import { canReport, findStory, makeRing, ringOf, startIndex, viewerQueue } from "@nawah/client"
import { MAX_STORY_VIDEO_MS, STORY_PHOTO_MS, type Story, storyOwnerKey } from "@nawah/contracts"
import { dirOf, locale } from "@nawah/ui/i18n"
import { One } from "one"
import { Gestures, useGesture } from "one/gestures"
import { useValue, type Value, Values } from "one/values"
import { useEffect, useMemo, useRef, useState } from "react"
import { useMobile } from "../../app/layout.ts"
import { groupHref, navigate, pastStoriesHref, personHref } from "../../app/nav.ts"
import { getUi, setUi, useUi } from "../../app/ui.ts"
import { useVisible } from "../../app/visible.ts"
import { t } from "../../i18n.ts"
import { fadeOf, reducedMotion, smooth, snappy, spring, useDrag, useRefs } from "../../motion/index.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  cn,
  Confirm,
  Icon,
  IconButton,
  type IconName,
  Menu,
  type MenuItem,
  press,
  Sheet,
  useToast,
} from "../../ui/index.ts"
import { word } from "../../ui/words.ts"
import { copyText } from "../channels/data.ts"
import { canShare } from "../group/share"
import { EmojiPicker } from "../conversation/composer/EmojiPicker.tsx"
import { openUrl } from "../conversation/message/open"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { onStage, SHADE, Stage } from "../profile/Stage.tsx"
import { openReport } from "../reports/open.ts"
import { manages, openComposer, ownerView, storyActions, storyAgo, useNow } from "./data.ts"
import { AUDIENCE_ICON, FIELD, hintOf, StageHint, StoryCard, StoryFrame } from "./frame.tsx"
import { bindStoryKeys } from "./keys"
import { passes } from "./passes.ts"
import { OwnerAvatar, StoryPicture } from "./parts.tsx"
import { type At, step, tapped, thrown, toOwner } from "./play.ts"
import { StoryVideo } from "./StoryVideo"
import { Viewers } from "./Viewers.tsx"

const close = () => setUi({ storyViewer: null })
const isRtl = () => dirOf(locale()) === "rtl"
const QUICK = ["❤️", "😂", "😮", "👏", "🔥"] as const
const LINEAR = [0, 0, 1, 1] as const
/** A picture that takes longer than this isn't coming. */
const PATIENCE = 12_000

/** A video its own length, up to a minute; the rest five seconds. */
const lengthOf = (s: Story) =>
  s.content._tag === "media" && s.content.media.kind === "video"
    ? Math.min(MAX_STORY_VIDEO_MS, s.content.media.durationMs ?? 15_000)
    : STORY_PHOTO_MS

/** What it plays, fixed as it opens: a ring that turns seen moves in the row, not here. */
const useQueue = () => {
  const { store } = useSessionState()
  const open = useUi((u) => u.storyViewer)!
  return useMemo(() => {
    const now = Date.now()
    if (open.stories?.length) return [makeRing(open.stories[0]!.owner, open.stories)]
    const one = ringOf(store, open.ownerKey, now)
    if (open.only) return one ? [one] : []
    const me = store.me?.person.id
    const queue = viewerQueue(store, now).filter((r) => open.ownerKey === me || storyOwnerKey(r.owner) !== me)
    return queue.some((r) => storyOwnerKey(r.owner) === open.ownerKey) ? queue : one ? [one] : []
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fixed as it opens
  }, [open])
}

export const StoryViewer = () => {
  const open = useUi((u) => u.storyViewer)
  return open ? <Viewer key={`${open.ownerKey}:${open.storyId ?? ""}:${open.only}`} /> : null
}

const Viewer = () => {
  const open = useUi((u) => u.storyViewer)!
  const queue = useQueue()
  const [at, setAt] = useState<At>(() => {
    const owner = Math.max(
      0,
      queue.findIndex((r) => storyOwnerKey(r.owner) === open.ownerKey),
    )
    const ring = queue[owner]
    const asked = open.storyId ? (ring?.stories.findIndex((s) => s.id === open.storyId) ?? -1) : -1
    return { owner, story: asked >= 0 ? asked : ring && !open.stories ? startIndex(ring) : 0 }
  })
  const story = queue[at.owner]?.stories[at.story]
  if (!story) return <Ended />
  return <Playing queue={queue} at={at} story={story} setAt={setAt} />
}

/** It was there when I pressed it, and isn't any more. */
const Ended = () => (
  <Stage label={t("story.viewer")} onClose={close}>
    <StoryFrame panel={null}>
      <StoryCard>
        <div className="absolute end-1 top-1">
          <IconButton label={t("common.close")} icon="close" className={onStage} onClick={close} />
        </div>
        <Instead icon="clock" title={t("sto.ended")} text={t("sto.endedText")} />
      </StoryCard>
    </StoryFrame>
  </Stage>
)

/** In the picture's place. */
const Instead = ({
  icon,
  title,
  text,
  onRetry,
}: {
  icon: IconName
  title: string
  text: string
  onRetry?: () => void
}) => (
  <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 px-10 text-center">
    <Icon name={icon} size={36} />
    <h2 className="m-0 text-title font-bold">{title}</h2>
    <p className="m-0 text-sub">{text}</p>
    {onRetry ? (
      <Button className="mt-3 bg-stage-ctl text-stage-ink" onClick={onRetry}>
        {word("tryAgain")}
      </Button>
    ) : null}
  </div>
)

type Shown = "loading" | "ready" | "failed"

/** The photo or video, and whether it has come. */
const useMedia = (story: Story) => {
  const media = story.content._tag === "media" ? story.content.media : null
  const [tries, setTries] = useState(0)
  const url = useMediaUrl(media?.id ?? null)
  const key = `${story.id}:${tries}`
  const [said, setSaid] = useState<{ readonly key: string; readonly shown: Shown }>({ key, shown: "loading" })
  const shown: Shown = media === null ? "ready" : said.key === key ? said.shown : "loading"
  const say = (next: Shown) => setSaid({ key, shown: next })
  useEffect(() => {
    if (shown !== "loading") return
    const timer = setTimeout(() => say("failed"), PATIENCE)
    return () => clearTimeout(timer)
  }, [key, shown])
  return { media, url, key, shown, say, retry: () => setTries((n) => n + 1) }
}

/** The bars at the top: those seen, this one filling, the rest empty. `onDone`: its time is over. */
const Bars = ({
  count,
  at,
  length,
  running,
  onDone,
}: {
  count: number
  at: number
  length: number
  running: boolean
  onDone: () => void
}) => {
  const fill = useValue(0)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    if (!running) return void fill.stopAnimation()
    let live = true
    void fill
      .setSource(Values.timing(1, { duration: Math.max(1, length * (1 - fill.get())), easing: LINEAR }))
      .then((ended) => live && ended && fill.get() >= 1 && done.current())
    return () => {
      live = false
      fill.stopAnimation()
    }
  }, [running, length, fill])
  return (
    <div aria-hidden="true" className="flex gap-1 px-1">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className="h-0.75 flex-1 overflow-hidden rounded-pill bg-[color-mix(in_srgb,var(--stage-ink)_38%,transparent)]"
        >
          {i > at ? null : i < at ? (
            <span className="block h-full rounded-pill bg-stage-ink" />
          ) : (
            <span
              data-filling=""
              className="block h-full origin-left rounded-pill bg-stage-ink rtl:origin-right"
              motion={{ scaleX: fill }}
            />
          )}
        </span>
      ))}
    </div>
  )
}

const Playing = ({
  queue,
  at,
  story: snapshot,
  setAt,
}: {
  queue: ReturnType<typeof useQueue>
  at: At
  story: Story
  setAt: (at: At) => void
}) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const toast = useToast()
  const docked = useMobile()
  const now = useNow(15_000)
  const visible = useVisible()
  const actions = storyActions(session)
  const ring = queue[at.owner]!
  // As it is now (viewed, my reaction, who saw it); as it was once it is gone.
  const story = findStory(store, snapshot.id) ?? snapshot
  const owner = ownerView(store, story.owner)
  const author = story.owner._tag === "group" ? ownerView(store, story.authorId) : null
  const mine = manages(store, story)
  const media = useMedia(story)

  const [stopped, setStopped] = useState(false)
  const [held, setHeld] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [typing, setTyping] = useState(false)
  const [over, setOver] = useState<"menu" | "viewers" | "emoji" | "delete" | null>(null)
  const [draft, setDraft] = useState("")
  // It waits for a reply that isn't sent yet, also once the keyboard is closed: the next Story starts with an empty field.
  const replying = typing || draft !== ""
  const running = media.shown === "ready" && visible && !stopped && !held && !dragging && !replying && over === null

  useEffect(() => {
    actions.view(story)
    setDraft("")
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per Story
  }, [story.id])

  // ── going on ──
  const go = (by: 1 | -1) => {
    const next = step(queue, at, by)
    if (next) setAt(next)
    else if (by === 1) close()
  }
  const x = useValue(0)
  const y = useValue(0)
  const card = useRef<HTMLDivElement | null>(null)
  const width = () => card.current?.getBoundingClientRect().width ?? 400
  /** This person leaves to one side and the next comes in from the other. */
  const goOwner = async (by: 1 | -1, velocity = 0) => {
    const next = toOwner(queue, at, by)
    if (!next) {
      if (by === 1) return close()
      return void spring(x, 0, smooth, velocity)
    }
    const away = (isRtl() ? by : -by) * (width() + 24)
    if (!reducedMotion()) {
      // The next one comes in as this one leaves the screen, not once its spring has come to rest.
      if (!(await passes(x, away * 0.9, spring(x, away, snappy, velocity)))) return
      x.set(-away)
    }
    setAt(next)
    void spring(x, 0, smooth, 0)
  }
  const keys = useRef({ go, goOwner })
  keys.current = { go, goOwner }
  useEffect(
    () =>
      over !== null
        ? undefined
        : bindStoryKeys(isRtl(), (k) => {
            if (k === "next") keys.current.go(1)
            else if (k === "prev") keys.current.go(-1)
            else if (k === "pause") setStopped((p) => !p)
            else void keys.current.goOwner(k === "nextOwner" ? 1 : -1)
          }),
    [over],
  )

  // ── a finger ──
  const sideways = useDrag({
    value: x,
    axis: "x",
    activeOffsetX: [-10, 10],
    failOffsetY: [-12, 12],
    onMove: () => setDragging(true),
    onRelease: ({ at: to, velocity, dragged }) => {
      setDragging(false)
      if (!dragged || !thrown(to, velocity, 90)) return void spring(x, 0, smooth, velocity)
      void goOwner(to < 0 !== isRtl() ? 1 : -1, velocity)
    },
  })
  const down = useDrag({
    value: y,
    axis: "y",
    activeOffsetY: [-10, 10],
    failOffsetX: [-12, 12],
    limit: (to) => Math.max(0, to),
    onMove: () => setDragging(true),
    onRelease: ({ at: to, velocity, dragged }) => {
      setDragging(false)
      if (dragged && velocity >= 0 && thrown(to, velocity, 120)) return close()
      void spring(y, 0, smooth, velocity)
    },
  })
  const hold = Gestures.longPress({
    minDuration: 250,
    onStart: () => setHeld(true),
    onFinalize: () => setHeld(false),
  } as never)
  const tap = Gestures.tap({
    onEnd: (e, ok) => {
      if (!ok) return
      const box = card.current?.getBoundingClientRect()
      go(tapped(box ? (e.windowX - box.left) / box.width : 1, isRtl()))
    },
  })
  const gestures = useGesture(Gestures.race(sideways, down, hold, tap))
  const surface = useRefs(useRef<unknown>(null), gestures)

  // ── what can be done with it ──
  const fail = (e: Error) => toast(e.message)
  const react = (emoji: string | null) =>
    void actions.react(story, emoji).then(() => emoji && toast(t("sto.sent")), fail)
  const send = () => {
    const body = draft.trim()
    if (body === "") return
    void actions.reply(story, body).then(() => {
      setDraft("")
      toast(t("sto.sent"))
    }, fail)
  }
  const words = story.caption || (story.content._tag === "text" ? story.content.text : "")
  const saves = (story.allowSaving || mine) && media.media !== null
  const items: ReadonlyArray<MenuItem> = [
    ...(mine
      ? [
          {
            value: "keep",
            label: t(story.keepOnProfile ? "story.unkeep" : "story.keep"),
            icon: "user" as const,
          },
        ]
      : []),
    ...(mine && words !== ""
      ? [
          {
            value: "share",
            label: t(canShare() ? "story.share" : "post.copy"),
            icon: canShare() ? ("share" as const) : ("copy" as const),
          },
        ]
      : []),
    ...(saves ? [{ value: "save", label: t("sto.saveDevice"), icon: "download" as const }] : []),
    ...(mine
      ? [{ value: "delete", label: t("story.delete"), icon: "trash" as const, danger: true, separated: true }]
      : [
          { value: "hide", label: t("sto.hide"), icon: "eyeOff" as const },
          ...(canReport(store, story.authorId)
            ? [{ value: "report", label: t("report.do"), icon: "flag" as const, danger: true }]
            : []),
        ]),
  ]
  const pick = (v: string) => {
    switch (v) {
      case "keep":
        return void actions
          .keep(story, !story.keepOnProfile)
          .then(() => toast(t(story.keepOnProfile ? "story.unkept" : "story.kept")), fail)
      case "share":
        return canShare()
          ? void One.Share.share([{ type: "text", value: words }]).catch(() => {})
          : copyText(words, toast)
      case "save":
        return media.url && media.media ? void openUrl(media.url, media.media.name) : undefined
      case "report":
        close()
        return openReport(
          { kind: "story", id: story.id },
          { person: { id: story.authorId, name: (author ?? owner).name } },
        )
      case "delete":
        return setOver("delete")
      case "hide":
        return void actions.hide(story.owner, true).then(() => {
          toast(t("story.hidden", { name: owner.name }))
          void goOwner(1)
        }, fail)
    }
  }
  const visit = () => {
    close()
    void navigate(owner.mine ? pastStoriesHref : owner.kind === "group" ? groupHref(owner.key) : personHref(owner.key))
  }

  const time = storyAgo(story.createdAt, now)
  const name = owner.mine ? t("story.mine") : owner.name
  const chrome = cn("transition-opacity duration-fade", held && "opacity-0")
  const arrow = (side: "prev" | "next") => (
    <span
      className={cn(
        "absolute top-1/2 -mt-5.5 flex rounded-pill",
        docked ? "bg-[color-mix(in_srgb,var(--stage)_45%,transparent)]" : "bg-stage-ctl",
        side === "prev" ? (docked ? "start-1" : "-start-16") : docked ? "end-1" : "-end-16",
        chrome,
      )}
    >
      <IconButton
        label={t(side === "prev" ? "sto.prev" : "story.next")}
        icon={side === "prev" ? "chevronLeft" : "chevronRight"}
        className={cn(onStage, "rtl:-scale-x-100")}
        onClick={() => go(side === "prev" ? -1 : 1)}
      />
    </span>
  )

  const picture =
    media.shown === "failed" ? (
      <Instead
        icon="offline"
        title={t(connection === "offline" ? "con.offlineTitle" : "sto.failed")}
        text={t(connection === "offline" ? "sto.offline" : "story.tryLater")}
        onRetry={media.retry}
      />
    ) : media.media === null ? (
      <StoryPicture content={story.content} />
    ) : (
      <>
        {media.url ? (
          media.media.kind === "video" ? (
            <StoryVideo
              key={media.key}
              url={media.url}
              paused={!running && media.shown === "ready"}
              onReady={() => media.say("ready")}
              onFailed={() => media.say("failed")}
            />
          ) : (
            <img
              key={media.key}
              src={media.url}
              alt=""
              className="h-full w-full object-cover"
              onLoad={() => media.say("ready")}
              onError={() => media.say("failed")}
            />
          )
        ) : null}
        {media.shown === "loading" ? (
          <div
            role="status"
            aria-label={t("sto.loading")}
            className="absolute inset-0 flex items-center justify-center bg-stage-ctl"
          >
            {/* Not a border with one side of another color: Android leaves gaps between the sides. */}
            <span className="h-9 w-9 animate-spin text-stage-ink motion-reduce:animate-none">
              <svg viewBox="0 0 36 36" width={36} height={36} fill="none" stroke="currentColor" strokeWidth={3}>
                <circle cx={18} cy={18} r={16.5} opacity={0.2} />
                <path d="M6.33 6.33a16.5 16.5 0 0 1 23.34 0" />
              </svg>
            </span>
          </div>
        ) : null}
      </>
    )

  return (
    <Stage label={t("story.viewer")} onClose={close}>
      <StoryFrame
        panel={
          // There is nothing to say about one that isn't here.
          media.shown === "failed" && !mine ? null : mine ? (
            <div className="flex items-center gap-1 px-1 pb-1">
              <Button className={cn(FIELD, "flex-1")} onClick={() => setOver("viewers")}>
                <Icon name="eye" size={20} />
                {t("sto.seenBy", { count: story.viewCount })}
              </Button>
              <IconButton
                label={t("sto.add")}
                icon="plus"
                className={onStage}
                onClick={() => {
                  close()
                  openComposer(story.owner._tag === "group" ? story.owner.groupId : null)
                }}
              />
            </div>
          ) : (
            <>
              <div role="group" aria-label={t("sto.react")} className="flex justify-between">
                {QUICK.map((e) => {
                  const on = story.myReaction === e
                  return (
                    <button
                      key={e}
                      type="button"
                      aria-label={t("body.react", { emoji: e })}
                      aria-pressed={on}
                      className={cn(
                        "color-emoji flex h-hit w-hit items-center justify-center rounded-pill text-emoji",
                        press,
                        on && "bg-stage-ctl",
                      )}
                      onClick={() => react(on ? null : e)}
                    >
                      {e}
                    </button>
                  )
                })}
                {story.myReaction && !QUICK.some((e) => e === story.myReaction) ? (
                  <button
                    type="button"
                    aria-label={`${t("story.unreact")}: ${story.myReaction}`}
                    aria-pressed
                    className={cn(
                      "color-emoji flex h-hit w-hit items-center justify-center rounded-pill bg-stage-ctl text-emoji",
                      press,
                    )}
                    onClick={() => react(null)}
                  >
                    {story.myReaction}
                  </button>
                ) : null}
                <IconButton
                  label={t("moreReactions")}
                  icon="plus"
                  className={onStage}
                  onClick={() => setOver("emoji")}
                />
              </div>
              <form
                className={cn("flex items-center rounded-pill p-1", FIELD)}
                onSubmit={(e) => {
                  e.preventDefault()
                  send()
                }}
              >
                <span className="relative flex min-w-0 flex-1 items-center">
                  <input
                    value={draft}
                    maxLength={4000}
                    dir={draft === "" ? undefined : "auto"}
                    aria-label={t("story.reply")}
                    {...hintOf(t("sto.reply"))}
                    className={cn(
                      "h-hit min-w-0 flex-1 rounded-pill bg-transparent! px-4 text-body outline-none",
                      FIELD,
                    )}
                    onChange={(e) => setDraft(e.currentTarget.value)}
                    onFocus={() => setTyping(true)}
                    onBlur={() => setTyping(false)}
                  />
                  <StageHint words={t("sto.reply")} value={draft} className="start-4 text-body" />
                </span>
                <IconButton
                  label={t("story.send")}
                  icon="send"
                  type="submit"
                  disabled={draft.trim() === ""}
                  className={onStage}
                />
              </form>
            </>
          )
        }
      >
        <div
          ref={(el: HTMLDivElement | null) => void (card.current = el)}
          className="relative h-full w-full"
          motion={{ translateX: x, translateY: y, opacity: fadeOf(x) }}
        >
          <StoryCard>
            <div className="absolute inset-0">{picture}</div>
            {/* The finger's side: under the buttons, over the picture. */}
            {media.shown === "failed" ? null : (
              <div ref={surface as never} data-story-surface="" className="absolute inset-0 touch-none" />
            )}
            <div
              className={cn(
                "pointer-events-none absolute inset-x-0 top-0 bg-linear-to-b px-2 pt-3 pb-8",
                SHADE,
                chrome,
              )}
            >
              <Bars
                key={story.id}
                count={ring.stories.length}
                at={at.story}
                length={lengthOf(story)}
                running={running}
                onDone={() => go(1)}
              />
              <div className="pointer-events-auto flex items-center pt-1">
                <button
                  type="button"
                  className={cn(
                    "flex min-h-hit min-w-0 flex-1 items-center gap-2.5 rounded-control px-1 text-start",
                    press,
                  )}
                  onClick={visit}
                >
                  <OwnerAvatar owner={owner} size={36} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b dir="auto" className="block truncate text-sub leading-tight font-semibold">
                      {name}
                    </b>
                    <span className="flex min-w-0 items-center gap-1 text-meta leading-tight">
                      <span className="truncate">{author ? `${author.name} · ${time}` : time}</span>
                      {story.audience ? (
                        <span
                          role="img"
                          aria-label={t(`story.audience.${story.audience._tag}`)}
                          className="flex shrink-0"
                        >
                          <Icon name={AUDIENCE_ICON[story.audience._tag]} size={14} />
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
                {media.shown === "failed" ? null : (
                  <IconButton
                    label={t(stopped ? "story.play" : "story.pause")}
                    icon={stopped ? "play" : "pause"}
                    className={onStage}
                    onClick={() => setStopped(!stopped)}
                  />
                )}
                <Menu
                  label={t("sto.menu")}
                  items={items}
                  onPick={pick}
                  open={over === "menu"}
                  onOpenChange={(o) => setOver(o ? "menu" : null)}
                  trigger={<IconButton label={t("sto.menu")} icon="more" className={onStage} />}
                />
                <IconButton label={t("common.close")} icon="close" className={onStage} onClick={close} />
              </div>
            </div>
            {story.caption && media.shown !== "failed" ? (
              <p
                dir="auto"
                className={cn(
                  "pointer-events-none absolute inset-x-0 bottom-0 m-0 bg-linear-to-t px-5 pt-10 pb-4 text-center! text-body font-medium wrap-anywhere",
                  SHADE,
                  chrome,
                )}
              >
                {story.caption}
              </p>
            ) : null}
          </StoryCard>
          {at.owner === 0 && at.story === 0 ? null : arrow("prev")}
          {at.owner === queue.length - 1 && at.story === ring.stories.length - 1 ? null : arrow("next")}
        </div>
      </StoryFrame>
      {/* What a screen reader hears as each one comes. */}
      <p aria-live="polite" className="sr-only">
        {[t("story.of", { name, time }), t("sto.position", { at: at.story + 1, count: ring.stories.length }), words]
          .filter(Boolean)
          .join(". ")}
      </p>
      <Sheet
        open={over === "emoji"}
        onCancel={() => setOver(null)}
        label={t("moreReactions")}
        title={t("moreReactions")}
        className="md:max-w-110"
      >
        <div className="flex h-96 min-h-0 flex-col">
          <EmojiPicker
            recent={getUi().recentEmoji}
            onPick={(emoji) => {
              setOver(null)
              setUi((u) => ({ recentEmoji: [emoji, ...u.recentEmoji.filter((e) => e !== emoji)].slice(0, 24) }))
              react(emoji)
            }}
          />
        </div>
      </Sheet>
      <Viewers story={story} open={over === "viewers"} onClose={() => setOver(null)} />
      <Confirm
        open={over === "delete"}
        onClose={() => setOver(null)}
        title={t("sto.deleteTitle")}
        text={t("sto.deleteText")}
        action={t("story.delete")}
        icon="trash"
        onConfirm={() =>
          void actions.remove(story).then(() => {
            toast(t("story.deleted"))
            if (ring.stories.length <= 1) close()
            else go(1)
          }, fail)
        }
      />
    </Stage>
  )
}

// The story viewer. Desktop: a 9:16 card on a dark backdrop, the owners before and after dimmed at its sides, ‹ ›
// beside it. Phone: the card fills the screen. Tap the end side for the next story and the start side for the one
// before, hold to pause, swipe sideways for the next owner, swipe down (or Esc) to close; arrow keys on a keyboard.
import { findStory, makeRing, ringOf, startIndex, viewerQueue } from "@nawah/client"
import {
  MAX_STORY_VIDEO_MS,
  STORY_PHOTO_MS,
  type Story,
  type StoryAudience,
  type StoryRing,
  storyOwnerKey,
} from "@nawah/contracts"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { dirOf, locale } from "@nawah/ui/i18n"
import { useMobile } from "../../app/mobile.ts"
import { getUi, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, Icon, IconButton, Layer, Menu, type MenuItem, useDismiss, useToast } from "../../ui/index.ts"
import { EmojiPicker } from "../conversation/composer/EmojiPicker.tsx"
import { openUrl } from "../conversation/message/open"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { ownerView, storyActions, storyAgo, useNow } from "./data.ts"
import { OwnerAvatar, StoryPicture } from "./parts.tsx"
import { bindStoryKeys } from "./keys"
import { StoryVideo } from "./StoryVideo"
import { ViewersPanel } from "./ViewersPanel.tsx"

const close = () => setUi({ storyViewer: null })
const RTL = () => dirOf(locale()) === "rtl"

/** How long a story shows: a video its own length (up to a minute), a photo or text card 5 s. */
const durationOf = (s: Story) =>
  s.content._tag === "media" && s.content.media.kind === "video"
    ? Math.min(MAX_STORY_VIDEO_MS, s.content.media.durationMs ?? 15_000)
    : STORY_PHOTO_MS

const audienceIcon = (a: StoryAudience) =>
  a._tag === "contacts" ? "contacts" : a._tag === "closeFriends" ? "star" : a._tag === "selected" ? "user" : "users"

/** The rings this viewer plays, fixed when it opens so the row's reordering (a ring turning seen) doesn't move it. */
const useQueue = () => {
  const { store } = useSessionState()
  const open = useUi((u) => u.storyViewer)!
  return useMemo(() => {
    const now = Date.now()
    if (open.stories) return [makeRing(open.stories[0]!.owner, open.stories)]
    const one = ringOf(store, open.ownerKey, now)
    if (open.only) return one ? [one] : []
    // Opened on someone else's ring, it plays the row; my own story stays out of it.
    const mine = open.ownerKey === store.me?.person.id
    const queue = viewerQueue(store, now).filter((r) => mine || storyOwnerKey(r.owner) !== store.me?.person.id)
    return queue.some((r) => storyOwnerKey(r.owner) === open.ownerKey) ? queue : one ? [one] : []
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fixed at open
  }, [open])
}

export const StoryViewer = () => {
  const open = useUi((u) => u.storyViewer)
  if (!open) return null
  return <Viewer key={`${open.ownerKey}:${open.storyId ?? ""}:${open.only}`} />
}

const Viewer = () => {
  const open = useUi((u) => u.storyViewer)!
  const queue = useQueue()
  const mobile = useMobile()
  const [owner, setOwner] = useState(() =>
    Math.max(
      0,
      queue.findIndex((r) => storyOwnerKey(r.owner) === open.ownerKey),
    ),
  )
  const firstAt = (ring: StoryRing | undefined, storyId: string | null) => {
    if (!ring) return 0
    const at = storyId ? ring.stories.findIndex((s) => s.id === storyId) : -1
    return at >= 0 ? at : open.stories ? 0 : startIndex(ring)
  }
  const [at, setAt] = useState(() => firstAt(queue[owner], open.storyId))
  useDismiss(close)

  const goOwner = (next: number) => {
    if (next < 0 || next >= queue.length) return close()
    setOwner(next)
    setAt(firstAt(queue[next], null))
  }
  const ring = queue[owner]
  const step = (d: 1 | -1) => {
    if (!ring) return close()
    const n = at + d
    if (n >= ring.stories.length) return goOwner(owner + 1)
    if (n < 0) return owner > 0 ? goOwner(owner - 1) : setAt(0)
    setAt(n)
  }

  // Arrow keys on a keyboard: ← → move between stories (in the reading direction), ↑ ↓ between owners.
  const keys = useRef({ step, owner, goOwner })
  keys.current = { step, owner, goOwner }
  useEffect(
    () =>
      bindStoryKeys(RTL(), (k) => {
        const { step, owner, goOwner } = keys.current
        if (k === "next") step(1)
        else if (k === "prev") step(-1)
        else goOwner(owner + (k === "nextOwner" ? 1 : -1))
      }),
    [],
  )

  if (!ring) return null
  const story = ring.stories[Math.min(at, ring.stories.length - 1)]!
  const card = (
    <Card
      key={story.id}
      ring={ring}
      at={at}
      story={story}
      mobile={mobile}
      onStep={step}
      onOwner={(d) => goOwner(owner + d)}
    />
  )
  return (
    <Layer>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("story.viewer")}
        className="story-viewer fixed inset-0 z-50 flex items-center justify-center bg-[#0b0b0f] text-white"
      >
        {mobile ? (
          card
        ) : (
          <>
            <IconButton
              label={t("common.close")}
              icon="close"
              size={22}
              className="absolute end-4 top-4 h-10 w-10 rounded-full text-white/80 hover:bg-white/10 hover:text-white"
              onClick={close}
            />
            <div className="flex h-full w-full items-center justify-center gap-6 px-6">
              <Neighbor ring={queue[owner - 1]} onOpen={() => goOwner(owner - 1)} />
              <NavButton side="prev" hidden={owner === 0 && at === 0} onClick={() => step(-1)} />
              {card}
              <NavButton side="next" hidden={false} onClick={() => step(1)} />
              <Neighbor ring={queue[owner + 1]} onOpen={() => goOwner(owner + 1)} />
            </div>
          </>
        )}
      </div>
    </Layer>
  )
}

const NavButton = ({ side, hidden, onClick }: { side: "prev" | "next"; hidden: boolean; onClick: () => void }) => (
  <button
    type="button"
    aria-label={t(side === "prev" ? "story.prev" : "story.next")}
    onClick={onClick}
    className={cn(
      "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20",
      hidden && "invisible",
    )}
  >
    <Icon name={side === "prev" ? "chevronLeft" : "chevronRight"} size={22} className="rtl:-scale-x-100" />
  </button>
)

/** The owner before or after, dimmed and small: a click moves there. */
const Neighbor = ({ ring, onOpen }: { ring: StoryRing | undefined; onOpen: () => void }) => {
  const { store } = useSessionState()
  if (!ring) return <div className="hidden w-[min(16vw,190px)] lg:block" />
  const owner = ownerView(store, ring.owner)
  const story = ring.stories[startIndex(ring)] ?? ring.stories[0]!
  return (
    <button
      type="button"
      aria-label={t("story.open", { name: owner.name })}
      onClick={onOpen}
      className="relative hidden aspect-[9/16] w-[min(16vw,190px)] shrink-0 overflow-hidden rounded-xl opacity-40 transition hover:opacity-60 lg:block"
    >
      <StoryPicture content={story.content} size="thumb" />
      <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/30">
        <OwnerAvatar owner={owner} size={44} />
        <span dir="auto" className="max-w-full truncate px-2 text-sm font-semibold">
          {owner.name}
        </span>
      </span>
    </button>
  )
}

/** The bars at the top: done, the current one filling, the rest empty. */
const Progress = ({
  count,
  at,
  duration,
  paused,
  onDone,
}: {
  count: number
  at: number
  duration: number
  paused: boolean
  onDone: () => void
}) => {
  const [elapsed, setElapsed] = useState(0)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    if (paused) return
    const tick = 100
    const timer = setInterval(() => setElapsed((e) => e + tick), tick)
    return () => clearInterval(timer)
  }, [paused])
  useEffect(() => {
    if (elapsed >= duration) done.current()
  }, [elapsed, duration])
  const fill = Math.min(1, elapsed / duration)
  return (
    <div className="flex gap-1" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35">
          <span
            className="block h-full origin-left rounded-full bg-white rtl:origin-right"
            style={{
              transform: `scaleX(${i < at ? 1 : i > at ? 0 : fill})`,
              transition: i === at && fill > 0 ? "transform 100ms linear" : "none",
            }}
          />
        </span>
      ))}
    </div>
  )
}

const Card = ({
  ring,
  at,
  story: snapshot,
  mobile,
  onStep,
  onOwner,
}: {
  ring: StoryRing
  at: number
  story: Story
  mobile: boolean
  onStep: (d: 1 | -1) => void
  onOwner: (d: 1 | -1) => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const now = useNow(15_000)
  const actions = storyActions(session)
  // The story as it is now (viewed, my reaction, view count), the snapshot once it's gone.
  const story = findStory(store, snapshot.id) ?? snapshot
  const owner = ownerView(store, story.owner)
  const author = story.owner._tag === "group" ? ownerView(store, story.authorId) : null
  const me = store.me?.person.id
  // The poster, or an admin of the Group whose story it is: they see views, and may keep or delete it.
  const manages =
    story.authorId === me ||
    (story.owner._tag === "group" && (store.groups[story.owner.groupId]?.me.role ?? "member") !== "member")
  const [held, setHeld] = useState(false)
  const [menu, setMenu] = useState(false)
  const [typing, setTyping] = useState(false)
  const [panel, setPanel] = useState<"none" | "react" | "viewers">("none")
  const [userPaused, setUserPaused] = useState(false)
  const [draft, setDraft] = useState("")
  const paused = held || menu || typing || panel !== "none" || userPaused
  const mediaUrl = useMediaUrl(story.content._tag === "media" ? story.content.media.id : null)

  useEffect(() => {
    actions.view(story)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per story
  }, [story.id])

  // Tap, hold, swipe: measured by hand so a hold doesn't also count as a tap.
  const press = useRef<{ x: number; y: number; t: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const surface = useRef<HTMLDivElement | null>(null)
  const down = (e: { clientX: number; clientY: number }) => {
    const timer = setTimeout(() => setHeld(true), 200)
    press.current = { x: e.clientX, y: e.clientY, t: Date.now(), timer }
  }
  const up = (e: { clientX: number; clientY: number }) => {
    const p = press.current
    press.current = null
    if (!p) return
    clearTimeout(p.timer)
    const wasHeld = held
    setHeld(false)
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    const rtl = RTL()
    if (dy > 100 && Math.abs(dy) > Math.abs(dx)) return close()
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) return onOwner(dx < 0 !== rtl ? 1 : -1)
    if (wasHeld || Date.now() - p.t > 350) return
    if (panel !== "none") return setPanel("none")
    const box = surface.current?.getBoundingClientRect()
    const x = box ? (e.clientX - box.left) / box.width : 1
    onStep(x < 0.33 !== rtl ? -1 : 1)
  }

  const hideFrom = () =>
    void actions
      .hide(story.owner, true)
      .then(() => {
        toast(t("story.hidden", { name: owner.name }))
        onOwner(1)
      })
      .catch((e: Error) => toast(e.message))

  const items: Array<MenuItem> = [
    ...(manages
      ? [
          {
            value: "keep",
            label: t(story.keepOnProfile ? "story.unkeep" : "story.keep"),
            icon: "pin" as const,
          },
        ]
      : [{ value: "hide", label: t("story.hideFrom", { name: owner.name.split(" ")[0]! }), icon: "eye" as const }]),
    ...((story.allowSaving || manages) && story.content._tag === "media"
      ? [{ value: "save", label: t("story.save"), icon: "download" as const }]
      : []),
    ...(manages
      ? [{ value: "delete", label: t("story.delete"), icon: "trash" as const, danger: true, separated: true }]
      : []),
  ]
  const pick = (v: string) => {
    setMenu(false)
    if (v === "keep")
      void actions
        .keep(story, !story.keepOnProfile)
        .then(() => toast(t(story.keepOnProfile ? "story.unkept" : "story.kept")))
        .catch((e: Error) => toast(e.message))
    else if (v === "hide") hideFrom()
    else if (v === "save" && mediaUrl && story.content._tag === "media")
      void openUrl(mediaUrl, story.content.media.name)
    else if (v === "delete") remove()
  }
  const remove = () =>
    void actions
      .remove(story)
      .then(() => {
        toast(t("story.deleted"))
        if (ring.stories.length <= 1) close()
        else onStep(1)
      })
      .catch((e: Error) => toast(e.message))

  const send = () => {
    const body = draft.trim()
    if (!body) return
    setDraft("")
    void actions
      .reply(story, body)
      .then(() => toast(t("story.replySent")))
      .catch((e: Error) => toast(e.message))
  }
  const react = (emoji: string | null) => {
    setPanel("none")
    if (emoji) setUi({ recentEmoji: [emoji, ...getUi().recentEmoji.filter((x) => x !== emoji)].slice(0, 24) })
    void actions
      .react(story, emoji)
      .then(() => emoji && toast(t("story.reactionSent")))
      .catch((e: Error) => toast(e.message))
  }
  // A short tap on the heart toggles ❤️; holding it opens the emoji picker.
  const heartHold = useRef<ReturnType<typeof setTimeout> | null>(null)
  const heartLong = useRef(false)

  const time = storyAgo(story.createdAt, now)
  const video =
    story.content._tag === "media" && story.content.media.kind === "video" && mediaUrl ? (
      <StoryVideo url={mediaUrl} paused={paused} />
    ) : undefined

  return (
    <article
      aria-label={t("story.of", { name: owner.name, time })}
      className={cn(
        "story-card relative flex flex-col overflow-hidden bg-black select-none",
        mobile
          ? "h-dvh w-full"
          : "aspect-[9/16] h-[min(92dvh,880px)] max-w-[calc(100vw-220px)] shrink-0 rounded-2xl shadow-2xl",
      )}
    >
      <div className="absolute inset-0">
        <StoryPicture content={story.content} video={video} />
      </div>
      {/* The tap and hold surface, under the header and footer. */}
      <div
        ref={surface}
        className="absolute inset-0"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => down(e)}
        onPointerUp={(e) => up(e)}
        onPointerCancel={() => {
          if (press.current) clearTimeout(press.current.timer)
          press.current = null
          setHeld(false)
        }}
      />
      <header
        className={cn(
          "relative flex flex-col gap-2.5 bg-gradient-to-b from-black/45 to-transparent px-3 pt-3 pb-6 transition-opacity",
          held && "opacity-0",
        )}
        style={mobile ? { paddingTop: "calc(env(safe-area-inset-top) + 8px)" } : undefined}
      >
        <Progress
          key={story.id}
          count={ring.stories.length}
          at={at}
          duration={durationOf(story)}
          paused={paused}
          onDone={() => onStep(1)}
        />
        <div className="flex items-center gap-2.5">
          <OwnerAvatar owner={owner} size={34} />
          <div className="min-w-0 flex-1 leading-tight">
            <div dir="auto" className="truncate text-sm font-semibold [text-shadow:0_1px_4px_rgba(0,0,0,.4)]">
              {owner.mine ? t("story.mine") : owner.name}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-white/80">
              <span>{author ? `${author.name} · ${time}` : time}</span>
              {story.audience ? (
                <span
                  className={cn("flex items-center gap-1", story.audience._tag === "closeFriends" && "text-[#4ade80]")}
                >
                  <span aria-hidden="true">·</span>
                  <Icon name={audienceIcon(story.audience)} size={12} />
                  <span>{t(`story.audience.${story.audience._tag}`)}</span>
                </span>
              ) : null}
            </div>
          </div>
          {mobile ? null : (
            <IconButton
              label={paused ? t("story.play") : t("story.pause")}
              icon={paused ? "play" : "pause"}
              size={16}
              className="h-8 w-8 rounded-full text-white hover:bg-white/15 hover:text-white"
              onClick={() => setUserPaused((p) => !p)}
            />
          )}
          {items.length > 0 ? (
            <Menu
              label={t("story.actions")}
              items={items}
              onPick={pick}
              open={menu}
              onOpenChange={setMenu}
              trigger={
                <button
                  type="button"
                  aria-label={t("story.actions")}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/15"
                >
                  <Icon name="more" size={18} />
                </button>
              }
            />
          ) : null}
          {mobile ? (
            <IconButton
              label={t("common.close")}
              icon="close"
              className="h-8 w-8 rounded-full text-white hover:bg-white/15 hover:text-white"
              onClick={close}
            />
          ) : null}
        </div>
      </header>
      <div className="pointer-events-none flex-1" />
      {story.caption ? (
        <p
          dir="auto"
          className="pointer-events-none relative px-4 pb-3 text-center text-[15px] leading-snug [text-shadow:0_1px_6px_rgba(0,0,0,.6)]"
        >
          {story.caption}
        </p>
      ) : null}
      <footer
        className={cn(
          "relative flex items-center gap-2 bg-gradient-to-t from-black/50 to-transparent px-3 pt-4 pb-3 transition-opacity",
          held && "opacity-0",
        )}
        style={mobile ? { paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" } : undefined}
      >
        {manages ? (
          <button
            type="button"
            onClick={() => setPanel("viewers")}
            className="flex h-10 items-center gap-2 rounded-full bg-white/15 px-4 text-sm font-medium backdrop-blur-md hover:bg-white/25"
          >
            <Icon name="eye" size={16} />
            {t("story.views", { count: story.viewCount })}
            {story.reactionCount > 0 ? (
              <span className="flex items-center gap-1 text-white/80">
                <Icon name="heart" size={14} />
                {story.reactionCount}
              </span>
            ) : null}
          </button>
        ) : (
          <>
            <form
              className="min-w-0 flex-1"
              onSubmit={(e) => {
                e.preventDefault()
                send()
              }}
            >
              <input
                value={draft}
                onChange={(e) => setDraft(e.currentTarget.value)}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                placeholder={t("story.replyTo", { name: owner.name.split(" ")[0]! })}
                aria-label={t("story.reply")}
                dir="auto"
                className="h-10 w-full rounded-full border border-white/35 bg-black/20 px-4 text-sm text-white outline-none backdrop-blur-md placeholder:text-white/70 focus:border-white/70"
              />
            </form>
            {draft.trim() ? (
              <IconButton
                label={t("story.send")}
                icon="send"
                className="h-10 w-10 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
                onClick={send}
              />
            ) : (
              <button
                type="button"
                aria-label={story.myReaction ? t("story.unreact") : t("story.like")}
                aria-pressed={story.myReaction !== null}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/15 active:scale-90"
                onPointerDown={() => {
                  heartLong.current = false
                  heartHold.current = setTimeout(() => {
                    heartLong.current = true
                    setPanel("react")
                  }, 450)
                }}
                onPointerUp={() => heartHold.current && clearTimeout(heartHold.current)}
                onPointerLeave={() => heartHold.current && clearTimeout(heartHold.current)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setPanel("react")
                }}
                onClick={() => {
                  if (heartLong.current) return
                  react(story.myReaction ? null : "❤️")
                }}
              >
                {story.myReaction ? (
                  <span className="text-[22px] leading-none">{story.myReaction}</span>
                ) : (
                  <Icon name="heart" size={24} />
                )}
              </button>
            )}
          </>
        )}
      </footer>
      {panel === "react" ? (
        <Panel onClose={() => setPanel("none")} label={t("moreReactions")}>
          <div className="text-[var(--ink)]">
            <EmojiPicker recent={getUi().recentEmoji} onPick={(c) => react(c)} />
          </div>
        </Panel>
      ) : null}
      {panel === "viewers" ? (
        <Panel onClose={() => setPanel("none")} label={t("story.viewersTitle")}>
          <ViewersPanel story={story} owner={owner} onDelete={remove} />
        </Panel>
      ) : null}
    </article>
  )
}

/** A sheet inside the card (viewers, reactions): the story stays behind it, paused. */
const Panel = ({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) => {
  useDismiss(onClose)
  return (
    <div className="absolute inset-0 z-10 flex flex-col justify-end bg-black/40" onClick={onClose}>
      <section
        aria-label={label}
        className="enter-rise max-h-[75%] overflow-y-auto rounded-t-2xl bg-[var(--bg)] p-3 text-[var(--ink)] shadow-[var(--shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div aria-hidden="true" className="mx-auto mb-2 h-1 w-9 rounded-full bg-[var(--rule-strong)]" />
        {children}
      </section>
    </div>
  )
}

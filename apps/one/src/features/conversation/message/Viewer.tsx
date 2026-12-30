// Photos and videos of a message, over the whole window. A photo flies out of its bubble and back; swipe or the arrows go
// to the next, a pull down closes, two fingers, a double tap or the button zoom. Who sent it, when, its words, and what
// can be done with it are always there to read.
import { applyLive, dayLabel, directory, sameId, timeLabel, whoOf } from "@nawah/client"
import type { Media, Message } from "@nawah/contracts"
import { dirOf, locale } from "@nawah/ui/i18n"
import { fadeMs } from "@nawah/ui/tokens"
import { useWindowSize } from "one"
import { Gestures, useGesture } from "one/gestures"
import * as UI from "one/ui"
import { useDerive, useValue, Values } from "one/values"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useLayout } from "../../../app/layout.ts"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { type Box, boxOf, flight, reducedMotion, smooth, snappy, speedometer, spring } from "../../../motion/index.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { cn, Confirm, Icon, IconButton, type IconName, Layer, press, useToast } from "../../../ui/index.ts"
import { SCREEN } from "../../../ui/LayerBox.tsx"
import { enter, focused } from "../../../ui/behind"
import { pushDismiss } from "../../../ui/dismiss.ts"
import { useNoticePlace } from "../../../ui/noticePlace.ts"
import { Notices, useNotices } from "../../../ui/Notices.tsx"
import { reportMessage } from "../../reports/open.ts"
import type { MessageActions } from "./actions.ts"
import { mayReport } from "./may.ts"
import { openUrl } from "./open"
import { canShare, shareMedia } from "./share"
import { useMedia, useMediaUrl } from "./useMediaUrl.ts"
import { VideoStage, VideoThumb } from "./Video"

export interface ViewerPhoto {
  readonly m: Message
  readonly media: Media
}

/** Small pictures on each side of the open one: a chat may have thousands. */
const AROUND = 9
const web = process.env.ONE_PLATFORM === "web"
const ZOOM = 2.5
const MOST = 5
const soft = "hover:bg-stage-ctl"

/** One picture of the row, drawn whole; its neighbours too, so a swipe shows what comes. */
const Slide = ({ m, playing }: { m: Media; playing: boolean }) => {
  const { url, failed, insecure, retry } = useMedia(m.id)
  const [broken, setBroken] = useState(false)
  if (failed || broken)
    return (
      <div role="alert" className="flex flex-col items-center gap-3 text-center">
        <span className="max-w-80 px-4">{t(insecure ? "see.insecure" : "see.didntLoad")}</span>
        {insecure ? null : (
          <button
            type="button"
            className={cn(
              "flex min-h-hit items-center justify-center rounded-pill bg-stage-ctl px-5 text-sub font-semibold",
              press,
            )}
            onClick={() => {
              setBroken(false)
              retry()
            }}
          >
            {t("unsent.retry")}
          </button>
        )}
      </div>
    )
  if (!url) return null
  if (m.kind !== "video")
    return (
      // The press is the row's: a browser would drag the picture itself.
      <img
        src={url}
        alt={m.name}
        className="pointer-events-none max-h-full max-w-full object-contain select-none"
        onError={() => setBroken(true)}
      />
    )
  return playing ? (
    <VideoStage url={url} name={m.name} />
  ) : (
    <div className="aspect-video max-h-full w-full">
      <VideoThumb url={url} />
    </div>
  )
}

const Thumb = ({ m }: { m: Media }) => {
  const url = useMediaUrl(m.id)
  return m.kind === "video" ? (
    <VideoThumb url={url} />
  ) : url ? (
    <img src={url} alt="" className="h-full w-full object-cover" />
  ) : null
}

/** `flat`: beside its word, where there is no height for a word under it. */
const Act = ({ icon, label, flat, onClick }: { icon: IconName; label: string; flat: boolean; onClick: () => void }) => (
  <button
    type="button"
    className={cn(
      "flex items-center justify-center rounded-control text-label font-medium",
      flat ? "min-h-hit gap-2 px-3" : "min-h-13 max-w-23 min-w-0 flex-1 flex-col gap-1",
      soft,
      press,
    )}
    onClick={onClick}
  >
    <Icon name={icon} size={22} />
    {label}
  </button>
)

const LANDED = { x: 0, y: 0, scaleX: 1, scaleY: 1 }

export const Viewer = ({
  photos,
  start,
  from,
  act,
  onChanged,
  onAt,
  onClose,
}: {
  /** In the order they are swiped through, each with the message it is in: one message's, or all of a chat's. */
  photos: ReadonlyArray<ViewerPhoto>
  start: number
  /** Where the item at an index stands in the bubble, to fly out of and back into; null when it is off the screen. */
  from: (index: number) => Box | null
  act: MessageActions
  /** A message as it is with one of its photos deleted. */
  onChanged?: (message: Message) => void
  /** Which one is open: its place in the bubble is empty meanwhile. */
  onAt: (index: number) => void
  onClose: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [asking, setAsking] = useState(false)
  const { size } = useLayout()
  const win = useWindowSize()
  const rtl = dirOf(locale()) === "rtl"
  const [at, setAt] = useState(start)
  const [zoomed, setZoomed] = useState(false)
  // One deleted here or elsewhere leaves the row while I look at it.
  const { m, media: item } = photos[at] ?? photos.at(-1)!
  const items = photos.map((x) => x.media)
  const keyOf = (i: number) => `${photos[i]!.m.id} ${photos[i]!.media.id}`
  /** How many of them its message has. */
  const album = photos.flatMap((x) => (x.m.id === m.id ? [x.media.kind] : []))
  const own = album.length
  const kinds = album.every((k) => k === "video") ? "videos" : album.includes("video") ? "mixed" : "photos"
  const { url, failed: noFile } = useMedia(item.id)
  const mine = sameId(m.authorId, store.me?.person.id)
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  /** `away`: on its way back into the bubble, where a finger may still catch it. */
  const closing = useRef<false | "away" | "sure">(false)
  const had = useRef(focused())
  const holds = useNoticePlace(true)
  const notices = useNotices().length

  /** The row of pictures, dragged sideways; the open one, pulled down; how far it has flown; the dark behind it. */
  const row = useValue(0)
  const pull = useValue(0)
  const fly = { x: useValue(0), y: useValue(0), sx: useValue(1), sy: useValue(1) }
  const dark = useValue(0)
  /** Under reduced motion nothing flies: the picture and the dark fade, in and out. */
  const [still] = useState(reducedMotion)
  const darken = (to: 0 | 1) =>
    still ? dark.setSource(Values.timing(to, { duration: fadeMs })) : spring(dark, to, smooth)
  const zoom = useValue(1)
  const pan = { x: useValue(0), y: useValue(0) }
  const y = useDerive(() => fly.y.get() + pull.get() + pan.y.get(), [])
  const x = useDerive(() => fly.x.get() + pan.x.get(), [])
  const sx = useDerive(() => fly.sx.get() * zoom.get(), [])
  const sy = useDerive(() => fly.sy.get() * zoom.get(), [])
  const shade = useDerive(() => dark.get() * Math.max(0.3, 1 - Math.abs(pull.get()) / 500), [])

  /** Where the open picture is drawn: its own shape inside the stage. */
  const landed = (i: number): Box | null => {
    const el = stage.current
    const media = items[i]
    if (!el || !media) return null
    const s = boxOf(el)
    const ratio = media.width && media.height ? media.width / media.height : s.width / s.height
    const width = Math.min(s.width, s.height * ratio)
    const height = width / ratio
    return { x: s.x + (s.width - width) / 2, y: s.y + (s.height - height) / 2, width, height }
  }
  const flyTo = (to: { x: number; y: number; scaleX: number; scaleY: number }) =>
    Promise.all([
      spring(fly.x, to.x, smooth),
      spring(fly.y, to.y, smooth),
      spring(fly.sx, to.scaleX, smooth),
      spring(fly.sy, to.scaleY, smooth),
    ])
  /** Between the bubble's box and the stage's, around the middle: the slide scales from its center. */
  const away = (i: number) => {
    const out = from(i)
    const over = landed(i)
    if (!out || !over || reducedMotion()) return null
    const f = flight(out, over)
    return {
      x: out.x + out.width / 2 - (over.x + over.width / 2),
      y: out.y + out.height / 2 - (over.y + over.height / 2),
      scaleX: f.scaleX,
      scaleY: f.scaleY,
    }
  }
  useLayoutEffect(() => {
    const f = away(start)
    if (f) {
      fly.x.set(f.x)
      fly.y.set(f.y)
      fly.sx.set(f.scaleX)
      fly.sy.set(f.scaleY)
    }
    void darken(1)
    void flyTo(LANDED)
  }, [])
  const close = (then?: () => void) => {
    if (closing.current) return
    closing.current = then || still ? "sure" : "away"
    const f = item.kind === "video" ? null : away(at)
    const done = (landed: boolean) => {
      if (!landed) return
      onClose()
      then?.()
    }
    const darkened = darken(0)
    if (still) return void darkened.then(done)
    if (!f) return void spring(pull, win.height * (pull.get() < 0 ? -1 : 1), smooth).then(done)
    void spring(pull, 0, smooth)
    void spring(zoom, 1, smooth)
    void spring(pan.x, 0, smooth)
    void spring(pan.y, 0, smooth)
    void flyTo(f).then((all) => done(all.every(Boolean)))
  }
  const live = useRef(close)
  live.current = close
  useLayoutEffect(() => enter(box.current, null, had.current), [])
  useEffect(() => pushDismiss(() => live.current()), [])

  const rest = () => {
    void spring(zoom, 1, snappy)
    void spring(pan.x, 0, snappy)
    void spring(pan.y, 0, snappy)
    setZoomed(false)
  }
  const toggleZoom = () => {
    if (zoomed) return rest()
    void spring(zoom, ZOOM, snappy)
    setZoomed(true)
  }

  // Next is toward the end of the line: left in English, right in Arabic.
  const side = rtl ? 1 : -1
  /** The one that stands where the row is at 0. Each has its place in the row and keeps it: moved back to 0 after every swipe,
   *  the row and the pictures changed in two different frames, and one of them was black. */
  const [first, setFirst] = useState(start)
  const placeOf = (i: number) => side * (i - first) * win.width
  useLayoutEffect(() => row.set(placeOf(at)), [win.width])
  /** To another at once: the pictures move, not the row. */
  const jump = (to: number) => {
    setFirst(first + to - at)
    setAt(to)
  }
  const go = (d: 1 | -1, velocity = 0) => {
    const to = at + d
    if (!items[to]) return void spring(row, placeOf(at), snappy, velocity)
    if (zoomed) rest()
    // The neighbour is already drawn beside it: the row goes there, then it is the open one, at the same place.
    void spring(row, placeOf(to), snappy, velocity).then((ok) => ok && setAt(to))
  }

  const [speed] = useState(() => speedometer())
  const held = useRef({ x: 0, y: 0, axis: null as "x" | "y" | null })
  const drag = Gestures.pan({
    onBegin: speed.start,
    onStart: () => {
      for (const v of [row, pull, pan.x, pan.y]) v.stopAnimation()
      if (closing.current === "away") {
        closing.current = false
        void darken(1)
        void flyTo(LANDED)
      }
      held.current = zoomed
        ? { x: pan.x.get(), y: pan.y.get(), axis: null }
        : { x: row.get(), y: pull.get(), axis: null }
    },
    onChange: (e) => {
      const h = held.current
      speed.move(e)
      if (zoomed) {
        const most = (v: number, room: number) => Math.max(-room, Math.min(room, v))
        pan.x.set(most(h.x + e.translation.x, (win.width * (zoom.get() - 1)) / 2))
        pan.y.set(most(h.y + e.translation.y, (win.height * (zoom.get() - 1)) / 2))
        return
      }
      // Android's first word is 0, 0: that is no direction yet.
      if (e.translation.x === 0 && e.translation.y === 0) return
      h.axis ??= Math.abs(e.translation.x) > Math.abs(e.translation.y) ? "x" : "y"
      if (h.axis === "y") return pull.set(h.y + e.translation.y)
      const by = h.x + e.translation.x - placeOf(at)
      // Past the first and the last it gives, and comes back.
      row.set(placeOf(at) + (items[at + (by * side > 0 ? 1 : -1)] ? by : by / 3))
    },
    onFinalize: (e, ok) => {
      if (zoomed || held.current.axis === null) return
      const v = ok ? speed.release(e) : { x: 0, y: 0 }
      if (held.current.axis === "y") {
        if (Math.abs(pull.get()) > 110 || Math.abs(v.y) > 900) return live.current()
        return void spring(pull, 0, snappy, v.y)
      }
      const by = row.get() - placeOf(at)
      const far = Math.abs(by) > win.width / 4 || Math.abs(v.x) > 500
      if (far) go(by * side > 0 ? 1 : -1, v.x)
      else void spring(row, placeOf(at), snappy, v.x)
    },
  })
  const pinched = useRef(1)
  const pinch = Gestures.pinch({
    wheel: true,
    onStart: () => {
      zoom.stopAnimation()
      pinched.current = zoom.get()
    },
    onChange: (e) => {
      zoom.set(Math.max(0.6, Math.min(MOST, pinched.current * e.scale)))
    },
    onEnd: () => {
      if (zoom.get() <= 1.05) rest()
      else setZoomed(true)
    },
  })
  const twice = Gestures.tap({ taps: 2, onEnd: (_, ok) => ok && toggleZoom() })
  const video = item.kind === "video"
  // A video has a slider and buttons of its own under the finger.
  const touch = useGesture(video ? drag : Gestures.simultaneous(drag, pinch, twice))

  useEffect(() => onAt(at), [at])
  const thumb = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    thumb.current?.scrollIntoView?.({ inline: "center", block: "nearest" })
  }, [at])
  useEffect(() => {
    if (!items[at]) jump(Math.max(0, items.length - 1))
  }, [items.length])
  const several = items.length > 1
  /** One of several goes alone, for everyone; the last one is the message itself, which has its own question. */
  const remove = () =>
    session.call("messages.deleteItem", { messageId: m.id, mediaId: item.id }).then(
      (message) => {
        session.update((s) =>
          applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
        )
        onChanged?.(message)
      },
      () => toast(t("talk.notDeleted")),
    )

  const by = whoOf(directory(store), m.authorId)
  const fail = (e: Error) => toast(e.message || t("common.error"))
  return (
    <Layer>
      <div aria-hidden="true" data-over="" className={cn("bg-stage", SCREEN)} motion={{ opacity: shade }} />
      <UI.Focus.Scope contain restore={!web} className="contents">
        <div
          ref={box}
          role="dialog"
          aria-modal
          aria-label={t("see.photos")}
          tabIndex={-1}
          data-surface="viewer"
          className={cn("flex flex-col text-stage-ink outline-none", SCREEN)}
          style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
          onKeyDown={(e) => {
            // The slider of a video has the arrows for itself.
            if ((e.target as { tagName?: string }).tagName === "INPUT") return
            if (e.key === "ArrowRight") go(rtl ? -1 : 1)
            else if (e.key === "ArrowLeft") go(rtl ? 1 : -1)
            else return
            e.preventDefault()
          }}
        >
          <div className="z-10 flex min-h-13 shrink-0 items-center gap-1 px-2 py-1" motion={{ opacity: dark }}>
            <IconButton
              label={t("attach.close")}
              icon="close"
              className={cn("text-stage-ink", soft)}
              onClick={() => close()}
            />
            <span className="flex min-w-0 flex-1 flex-col leading-snug">
              <b dir="auto" className="block truncate font-semibold">
                {by.name}
              </b>
              <span className="text-meta opacity-75">
                {dayLabel(m.createdAt, Date.now())} ·{" "}
                {/* Natively a span that may not break stands on a line of its own. */}
                <span className={process.env.ONE_PLATFORM === "web" ? "whitespace-nowrap" : undefined}>
                  {timeLabel(m.createdAt)}
                </span>
              </span>
            </span>
            {several ? (
              <span role="status" dir="ltr" className="px-2 tabular-nums">
                {at + 1} / {items.length}
              </span>
            ) : null}
            {video ? null : (
              <IconButton
                label={t(zoomed ? "see.zoomOut" : "see.zoomIn")}
                icon={zoomed ? "zoomOut" : "zoomIn"}
                className={cn("text-stage-ink", soft)}
                onClick={toggleZoom}
              />
            )}
          </div>

          <div ref={stage} className="relative min-h-0 flex-1">
            <div ref={touch} className="absolute inset-0 touch-none" {...(still ? { motion: { opacity: dark } } : {})}>
              {[at - 1, at, at + 1].map((i) =>
                items[i] ? (
                  <div
                    key={keyOf(i)}
                    aria-hidden={i !== at}
                    inert={i !== at}
                    className="absolute inset-0"
                    style={{ left: -placeOf(i), right: placeOf(i) }}
                    motion={{ translateX: row }}
                  >
                    <div
                      className="flex h-full w-full items-center justify-center"
                      {...(i === at ? { motion: { translateX: x, translateY: y, scaleX: sx, scaleY: sy } } : {})}
                    >
                      <Slide m={items[i]} playing={i === at} />
                    </div>
                  </div>
                ) : null,
              )}
            </div>
            {([-1, 1] as const).map((d) =>
              items[at + d] ? (
                <button
                  key={d}
                  type="button"
                  aria-label={t(d === 1 ? "see.next" : "see.prev")}
                  className={cn(
                    "absolute top-[calc(50%-26px)] flex h-13 w-13 items-center justify-center rounded-pill bg-[color-mix(in_srgb,var(--stage)_55%,transparent)] ring-1 ring-stage-ctl",
                    d === 1 ? "end-2.5" : "start-2.5",
                    press,
                  )}
                  motion={{ opacity: dark }}
                  onClick={() => go(d)}
                >
                  <Icon name={d === 1 ? "chevronRight" : "chevronLeft"} size={24} className="rtl:-scale-x-100" />
                </button>
              ) : null,
            )}
          </div>

          {/* Between the photo and its buttons, where they cover neither. */}
          {holds ? (
            <Notices latest={size === "short"} className={cn("z-10 shrink-0 px-3", notices > 0 && "py-2")} />
          ) : null}
          <div className="z-10 flex shrink-0 flex-col pb-2" motion={{ opacity: dark }}>
            {m.body !== "" && size !== "short" ? (
              <p className="m-0 max-h-24 overflow-y-auto px-5 pt-2 pb-1 text-center wrap-anywhere">
                <span dir="auto">{m.body}</span>
              </p>
            ) : null}
            {several && size !== "short" ? (
              <div className="flex overflow-x-auto py-1.5 [scrollbar-width:none]">
                <div className="mx-auto flex gap-1 px-2">
                  {items.map((x, i) =>
                    Math.abs(i - at) > AROUND ? null : (
                      <button
                        key={keyOf(i)}
                        ref={i === at ? thumb : undefined}
                        type="button"
                        aria-label={t(x.kind === "video" ? "see.video" : "see.photo", {
                          n: i + 1,
                          total: items.length,
                        })}
                        aria-current={i === at}
                        className={cn(
                          "h-hit w-hit shrink-0 overflow-hidden rounded-tight focus-visible:-outline-offset-2",
                          i === at ? "ring-2 ring-stage-ink" : "opacity-55",
                        )}
                        onClick={() => {
                          if (zoomed) rest()
                          jump(i)
                        }}
                      >
                        <Thumb m={x} />
                      </button>
                    ),
                  )}
                </div>
              </div>
            ) : null}
            <div className="flex justify-center gap-1 px-2 pt-1">
              <Act
                flat={size === "short"}
                icon="reply"
                label={t("body.reply")}
                onClick={() => close(() => act.reply(m, m.threadRootId !== null))}
              />
              <Act
                flat={size === "short"}
                icon="forward"
                label={t("see.forward")}
                onClick={() => close(() => act.forward([m.id]))}
              />
              {canShare && !noFile ? (
                <Act
                  flat={size === "short"}
                  icon="share"
                  label={t("see.share")}
                  onClick={() => url && void shareMedia(url, item.name, item.contentType).catch(fail)}
                />
              ) : null}
              {/* Also while its address is on the way: at each swipe they went for a frame. */}
              {noFile ? null : (
                <Act
                  flat={size === "short"}
                  icon="download"
                  label={t("see.download")}
                  onClick={() => url && void openUrl(url, item.name)}
                />
              )}
              {mayReport(store, m) ? (
                <Act
                  flat={size === "short"}
                  icon="flag"
                  label={t("report.do")}
                  onClick={() => close(() => reportMessage(store, m))}
                />
              ) : null}
              {mine ? (
                <Act
                  flat={size === "short"}
                  icon="trash"
                  label={t("talk.delete")}
                  onClick={() =>
                    own > 1 ? setAsking(true) : close(() => openSheet({ _tag: "DeleteMessages", ids: [m.id] }))
                  }
                />
              ) : null}
            </div>
          </div>
        </div>
      </UI.Focus.Scope>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t(`see.deleteAll.${kinds}`, { count: own })}
        text={t("see.deleteAllText")}
        icon="trash"
        action={t(`see.deleteAllGo.${kinds}`, { count: own })}
        onConfirm={() => close(() => act.remove([m.id], "everyone"))}
        // The others stay in the message.
        also={{ label: t(video ? "see.deleteOneVideo" : "see.deleteOnePhoto"), onPick: () => void remove() }}
      />
    </Layer>
  )
}

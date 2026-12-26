// The full-screen album viewer: swipe (or the arrows) between items, pinch or wheel to zoom an image, a video plays.
import type { Media } from "@nawah/contracts"
import { Gestures, useGesture } from "one/gestures"
import { useValue } from "one/values"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { smooth, spring } from "../../../motion/index.ts"
import { Icon, IconButton, Layer, useDismiss } from "../../../ui/index.ts"
import { openUrl } from "./open"
import { useMediaUrl } from "./useMediaUrl.ts"
import { VideoPlayer } from "./Video"

const Item = ({ m }: { m: Media }) => {
  const url = useMediaUrl(m.id)
  const scale = useValue(1)
  // Pinch (two fingers, or ctrl + wheel) zooms; letting go below 1× springs back.
  const ref = useGesture(
    Gestures.pinch({
      wheel: true,
      outputs: { scale },
      onEnd: () => {
        if (scale.get() < 1) void spring(scale, 1, smooth)
      },
    }),
  )
  if (!url) return null
  return m.kind === "video" ? (
    <VideoPlayer url={url} />
  ) : (
    <img
      ref={ref}
      src={url}
      alt={m.name}
      motion={{ scale }}
      className="max-h-full max-w-full object-contain"
      style={{ touchAction: "none" }}
    />
  )
}

export const Viewer = ({
  items,
  start,
  onClose,
}: {
  items: ReadonlyArray<Media>
  start: number
  onClose: () => void
}) => {
  const [at, setAt] = useState(start)
  const go = (d: number) => setAt((i) => Math.min(items.length - 1, Math.max(0, i + d)))
  // A horizontal swipe of 60 px moves one item (left: next, as in a photo app).
  const swipe = useGesture(
    Gestures.pan({
      onEnd: (e) => {
        if (Math.abs(e.translation.x) > 60 && Math.abs(e.translation.x) > Math.abs(e.translation.y))
          go(e.translation.x < 0 ? 1 : -1)
        else if (e.translation.y > 120) onClose()
      },
    }),
  )
  useDismiss(onClose)
  const m = items[at]
  if (!m) return null
  return (
    <Layer>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("media.viewer")}
        className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      >
        <div className="flex items-center gap-2 px-2 pt-[env(safe-area-inset-top)]">
          <IconButton label={t("attach.close")} icon="close" className="h-11 w-11 text-white" onClick={onClose} />
          <span className="flex-1 text-sm tabular-nums">
            {at + 1} / {items.length}
          </span>
          {m.kind === "video" ? null : <Download m={m} />}
        </div>
        <div ref={swipe} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
          <Item key={m.id} m={m} />
          {at > 0 ? (
            <button
              type="button"
              aria-label={t("media.prev")}
              className="absolute start-2 flex h-11 w-11 items-center justify-center rounded-full bg-white/10"
              onClick={() => go(-1)}
            >
              <Icon name="chevronLeft" size={22} className="rtl:-scale-x-100" />
            </button>
          ) : null}
          {at < items.length - 1 ? (
            <button
              type="button"
              aria-label={t("media.next")}
              className="absolute end-2 flex h-11 w-11 items-center justify-center rounded-full bg-white/10"
              onClick={() => go(1)}
            >
              <Icon name="chevronRight" size={22} className="rtl:-scale-x-100" />
            </button>
          ) : null}
        </div>
      </div>
    </Layer>
  )
}

/** Saves the file: the browser downloads it, a phone hands it to the app that opens it. */
export const Download = ({ m, className }: { m: Media; className?: string }) => {
  const url = useMediaUrl(m.id)
  return (
    <IconButton
      label={t("media.download")}
      icon="download"
      className={className ?? "h-11 w-11 text-white"}
      disabled={!url}
      onClick={() => url && void openUrl(url, m.name)}
    />
  )
}

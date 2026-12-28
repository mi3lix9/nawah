// The photos and videos of a message in one frame: rows of tiles that share a height, each as wide as its own shape asks.
import { albumLayout, formatDuration } from "@nawah/client"
import type { Media, Message } from "@nawah/contracts"
import { useWindowSize } from "one"
import { type ReactNode, useRef, useState } from "react"
import { useMobile } from "../../../app/layout.ts"
import { t } from "../../../i18n.ts"
import { type Box, boxOf } from "../../../motion/index.ts"
import { cn, Icon } from "../../../ui/index.ts"
import type { MessageActions } from "./actions.ts"
import { useMedia } from "./useMediaUrl.ts"
import { VideoThumb } from "./Video"
import { Viewer } from "./Viewer.tsx"

const GAP = 3

/** How wide what a message carries may be, here. */
export const useContentWidth = (most: number) => {
  const { width } = useWindowSize()
  return Math.min(most, Math.round(width * (useMobile() ? 0.72 : 0.5)))
}

export const Mosaic = ({
  ratios,
  tile,
}: {
  ratios: ReadonlyArray<number>
  tile: (index: number, size: { width: number; height: number }) => ReactNode
}) => {
  const width = useContentWidth(330)
  return (
    // Out to the bubble's edge, but for a thin rim.
    <div
      data-album=""
      className="-mx-2.25 -mt-1 mb-1 flex flex-col overflow-hidden rounded-card"
      style={{ width, gap: GAP }}
    >
      {albumLayout(ratios).map((row, r) => {
        const inner = width - GAP * (row.tiles.length - 1)
        return (
          <div key={r} className="flex" style={{ gap: GAP }}>
            {row.tiles.map((x) =>
              tile(x.index, { width: Math.floor(inner * x.width), height: Math.round(width * row.height) }),
            )}
          </div>
        )
      })}
    </div>
  )
}

export const PlayMark = () => (
  <span className="absolute inset-0 flex items-center justify-center text-stage-ink">
    <span className="flex h-14 w-14 items-center justify-center rounded-pill bg-[color-mix(in_srgb,var(--stage)_55%,transparent)]">
      <Icon name="play" size={26} />
    </span>
  </span>
)

/** A narrower tile has no room for a sentence. */
const WORDS = 200

const Tile = ({
  m,
  size,
  label,
  hidden,
  place,
  onOpen,
}: {
  m: Media
  size: { width: number; height: number }
  label: string
  /** Its picture is out, in the viewer. */
  hidden: boolean
  place: (el: Element | null) => void
  onOpen: () => void
}) => {
  const { url, failed, insecure, retry } = useMedia(m.id)
  return (
    <button
      ref={place as never}
      type="button"
      aria-label={insecure ? t("see.insecure") : failed ? `${t("see.didntLoad")}. ${t("unsent.retry")}` : label}
      className="relative overflow-hidden bg-surface-2 focus-visible:-outline-offset-2"
      style={size}
      onClick={failed ? retry : onOpen}
    >
      <span className={cn("absolute inset-0", hidden && "opacity-0")}>
        {failed ? (
          <span className="flex h-full w-full flex-col items-center justify-center gap-1 p-1 text-center text-meta text-ink">
            <Icon name="info" size={22} />
            {insecure ? (size.width >= WORDS ? t("see.insecure") : null) : t("unsent.retry")}
          </span>
        ) : m.kind === "video" ? (
          <VideoThumb url={url} />
        ) : url ? (
          <img src={url} alt="" className="h-full w-full object-cover" />
        ) : null}
      </span>
      {m.kind === "video" && !failed ? (
        <>
          <PlayMark />
          {m.durationMs !== null ? (
            <span className="absolute start-2 bottom-2 rounded-pill bg-[color-mix(in_srgb,var(--stage)_60%,transparent)] px-1.5 py-0.5 text-tiny font-semibold text-stage-ink tabular-nums">
              {formatDuration(m.durationMs)}
            </span>
          ) : null}
        </>
      ) : null}
    </button>
  )
}

const ratioOf = (m: { readonly width?: number | null; readonly height?: number | null }) =>
  m.width && m.height ? m.width / m.height : 1
export const ratiosOf = (items: ReadonlyArray<Parameters<typeof ratioOf>[0]>) => items.map(ratioOf)

export const Album = ({ m, items, act }: { m: Message; items: ReadonlyArray<Media>; act: MessageActions }) => {
  const [open, setOpen] = useState<number | null>(null)
  const [out, setOut] = useState<number | null>(null)
  const places = useRef<Array<Element | null>>([])
  const boxAt = (i: number): Box | null => {
    const el = places.current[i]
    if (!el) return null
    const box = boxOf(el)
    return box.width > 0 && box.y + box.height > 0 && box.y < globalThis.innerHeight ? box : null
  }
  return (
    <>
      <Mosaic
        ratios={ratiosOf(items)}
        tile={(i, size) => (
          <Tile
            key={items[i]!.id}
            m={items[i]!}
            size={size}
            label={t(items[i]!.kind === "video" ? "see.video" : "see.photo", { n: i + 1, total: items.length })}
            hidden={open !== null && out === i}
            place={(el) => {
              places.current[i] = el
            }}
            onOpen={() => {
              setOut(i)
              setOpen(i)
            }}
          />
        )}
      />
      {open !== null ? (
        <Viewer
          photos={items.map((media) => ({ m, media }))}
          start={open}
          from={boxAt}
          act={act}
          onAt={setOut}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  )
}

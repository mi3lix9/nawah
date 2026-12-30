// A sticker as the app shows it: big on its own (it loops, and its sound plays on a tap), or small in text, reactions
// and grids (it plays once, then again on a hover or tap).
import type { Sticker } from "@nawah/contracts"
import { formatDuration, isReportedSticker } from "@nawah/client"
import { One } from "one"
import { type ReactNode, useState } from "react"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon } from "../../ui/index.ts"
import { reachSticker } from "../conversation/message/reach.ts"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { StickerMedia } from "./StickerMedia"

/** Turns up by one on each hover (web) or tap: what makes a small sticker play again. */
const useReplay = () => {
  const [play, setPlay] = useState(0)
  const again = () => setPlay((n) => n + 1)
  return {
    play,
    again,
    hover:
      process.env.ONE_PLATFORM === "web"
        ? { onPointerEnter: (e: { pointerType: string }) => e.pointerType === "mouse" && again() }
        : {},
  }
}

/** Only the picture, in a box of `size`; the caller names it. */
export const StickerPicture = ({
  sticker,
  size,
  loop = false,
  play = 0,
}: {
  sticker: Pick<Sticker, "mediaId" | "format" | "tags"> & { readonly id?: Sticker["id"] }
  size: number
  loop?: boolean
  play?: number
}) => {
  const { store } = useSessionState()
  // One I reported: only its place stays.
  return sticker.id !== undefined && isReportedSticker(store, sticker.id) ? (
    <span
      aria-hidden="true"
      className="flex items-center justify-center text-muted"
      style={{ width: size, height: size }}
    >
      <Icon name="eyeOff" size={Math.min(24, size)} />
    </span>
  ) : (
    <StickerMedia sticker={sticker} size={size} loop={loop} play={play} />
  )
}

/** A sticker as a button: in a grid, a suggestion or a sheet. */
export const StickerButton = ({
  sticker,
  size,
  label,
  onClick,
  className,
  selected,
  keepFocus = false,
  children,
}: {
  sticker: Sticker
  size: number
  label?: string
  onClick: () => void
  className?: string
  /** One of a choice (the pack sheet's grid). */
  selected?: boolean
  /** The editor keeps its caret: the button doesn't take focus. */
  keepFocus?: boolean
  children?: ReactNode
}) => {
  const { play, hover } = useReplay()
  return (
    <button
      type="button"
      aria-label={label ?? `:${sticker.name}:`}
      aria-pressed={selected}
      data-sticker={sticker.name}
      className={cn(
        "relative flex items-center justify-center rounded-control outline-none transition-colors hover:bg-field focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset",
        selected && "bg-accent-soft ring-2 ring-accent ring-inset",
        className,
      )}
      {...hover}
      {...(keepFocus ? { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() } : {})}
      onClick={onClick}
    >
      <StickerPicture sticker={sticker} size={size} play={play} />
      {children}
    </button>
  )
}

/** Inside a message's text, a little taller than the line's letters; a tap opens its pack. */
export const InlineSticker = ({ sticker, onOpen }: { sticker: Sticker; onOpen?: (() => void) | undefined }) => {
  const { play, again, hover } = useReplay()
  return (
    <button
      type="button"
      aria-label={t("stickers.inText", { name: sticker.name })}
      data-inline-sticker={sticker.name}
      className={cn(
        "relative inline-block cursor-pointer rounded-tight border-0 bg-transparent p-0 align-[-6px] outline-none focus-visible:ring-2 focus-visible:ring-current",
        reachSticker,
      )}
      {...hover}
      onClick={() => {
        again()
        onOpen?.()
      }}
    >
      <StickerPicture sticker={sticker} size={INLINE_SIZE} play={play} />
    </button>
  )
}
export const INLINE_SIZE = 24

/** "0:02" with a speaker: this sticker has a sound. */
export const SoundBadge = ({ ms, className }: { ms: number; className?: string }) => (
  <span
    data-sound-badge=""
    className={cn(
      "pointer-events-none inline-flex items-center gap-1 rounded-pill bg-[color-mix(in_srgb,var(--stage)_60%,transparent)] px-1.5 py-0.5 text-tiny font-medium text-stage-ink tabular-nums",
      className,
    )}
  >
    <Icon name="volume" size={12} />
    {formatDuration(Math.max(1000, ms))}
  </span>
)

export const BIG_SIZE = 168

/**
 * A message that is one sticker. A tap plays its sound; without one, it opens the pack (`onOpen`). The pack of a sound
 * sticker is in the message's menu, so a second tap is always "again".
 */
export const BigSticker = ({
  sticker,
  onOpen,
  size = BIG_SIZE,
}: {
  sticker: Sticker
  onOpen: () => void
  size?: number
}) => {
  const { play, again } = useReplay()
  const sound = useMediaUrl(sticker.soundMediaId)
  const hasSound = sticker.soundMediaId !== null
  return (
    <button
      type="button"
      aria-label={
        hasSound
          ? `${t("stickers.playSound", { name: sticker.name })} ${formatDuration(Math.max(1000, sticker.soundMs ?? 0))}`
          : t("stickers.big", { name: sticker.name })
      }
      data-big-sticker={sticker.name}
      className="relative block rounded-card border-0 bg-transparent p-0 outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
      // Two quick taps play twice; they don't also reply or react, as on a bubble.
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={() => {
        if (!hasSound) return onOpen()
        again()
        // One sound at a time: the app's single player takes the new one.
        if (sound) One.Audio.play(sound).catch(() => {})
      }}
    >
      <StickerPicture sticker={sticker} size={size} loop play={play} />
      {hasSound ? <SoundBadge ms={sticker.soundMs ?? 0} className="absolute end-1 bottom-1" /> : null}
    </button>
  )
}

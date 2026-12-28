// The skin tones of one emoji, in a small card by it: none and the five, and for two people each pair.
import { type SetEmoji, toneChoices, tonedEmoji, toneLabel } from "@nawah/client"
import { useEffect, useRef } from "react"
import { t } from "../../../i18n.ts"
import { chosenRow, cn, useDismiss } from "../../../ui/index.ts"
import { emojiFont } from "./emojiFont.ts"

const SIZE = 44
const PAD = 4

/** A cell's box inside the panel, and the panel's size. */
export interface ToneAnchor {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly width: number
  readonly height: number
}

export function ToneMenu({
  emoji,
  tone,
  at,
  focus,
  onPick,
  onClose,
}: {
  emoji: SetEmoji
  /** The remembered one. */
  tone: string
  at: ToneAnchor
  /** Opened from the keyboard: takes focus. A click or a long press leaves it in the composer. */
  focus: boolean
  onPick: (tone: string) => void
  onClose: () => void
}) {
  useDismiss(onClose)
  // The release that ends the long press can land on the backdrop: only a press that began there closes it.
  const pressed = useRef(false)
  const rows = toneChoices(emoji)
  const all = rows.flat()
  const w = rows[0]!.length * SIZE + PAD * 2 + 2
  const h = rows.length * SIZE + PAD * 2 + 2
  const clamp = (v: number, max: number) => Math.max(4, Math.min(v, max - 4))
  const above = at.y - h - 4
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  useEffect(() => {
    if (focus) buttons.current[Math.max(0, all.indexOf(tone))]?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it opens
  }, [])
  return (
    <>
      <div
        aria-hidden="true"
        className="absolute inset-0 z-10"
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={() => {
          pressed.current = true
        }}
        onClick={() => pressed.current && onClose()}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div
        role="menu"
        aria-label={t("emoji.tones", { name: emoji.name })}
        className="absolute z-20 rounded-control border border-rule bg-bg shadow-(--shadow)"
        style={{
          left: clamp(at.x + at.w / 2 - w / 2, at.width - w),
          top: clamp(above >= 4 ? above : at.y + at.h + 4, at.height - h),
          width: w,
          padding: PAD,
        }}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          const now = buttons.current.indexOf(e.target as HTMLButtonElement)
          const forward = e.key === "ArrowDown" || e.key === "ArrowRight"
          if (e.key === "Tab") onClose()
          if (now < 0 || (!forward && e.key !== "ArrowUp" && e.key !== "ArrowLeft")) return
          e.preventDefault()
          e.stopPropagation()
          buttons.current[(now + (forward ? 1 : all.length - 1)) % all.length]?.focus()
        }}
      >
        {rows.map((row, r) => (
          <div key={r} role="presentation" className="flex justify-center">
            {row.map((c) => {
              const i = all.indexOf(c)
              return (
                <button
                  key={c}
                  ref={(el) => {
                    buttons.current[i] = el
                  }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={c === tone ? "true" : "false"}
                  aria-label={`${emoji.name}, ${toneLabel(c)}`}
                  className={cn(
                    "flex shrink-0 items-center justify-center rounded-control text-emoji hover:bg-field focus-visible:-outline-offset-2",
                    c === tone && chosenRow,
                  )}
                  style={{ ...emojiFont, width: SIZE, height: SIZE }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(c)}
                >
                  {tonedEmoji(emoji, c)}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </>
  )
}

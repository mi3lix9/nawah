import { canIn, reactionKey, sameId, shownReactions, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useValue } from "one/values"
import { bounce, fadeOf, haptic, spring } from "../../../motion/index.ts"
import { t } from "../../../i18n.ts"
import { cn, Icon } from "../../../ui/index.ts"
import { pressInside } from "../../../ui/press.ts"
import { StickerPicture } from "../../stickers/Sticker.tsx"
import type { MessageActions } from "./actions.ts"
import { atRest } from "../../../motion/atRest.ts"
import { reach } from "./reach.ts"

/** What a finger presses. The web lays 44 over it (`reach`); natively the button itself is that high, around the chip. On Android
 *  those of two lines overlap, so that the bubble is no taller, and the row holds all of them: a touch ends at the parent's box. */
const IOS = process.env.ONE_PLATFORM === "ios"
const ANDROID = process.env.ONE_PLATFORM === "android"
const row = IOS ? "mt-0 -mb-1.5" : ANDROID ? "mt-0 -mb-1.5 gap-y-1.5 py-1.5" : "gap-y-1.5"
const button = cn(
  "group relative inline-flex min-w-hit rounded-pill",
  IOS || ANDROID ? "h-hit items-center" : "h-8",
  ANDROID && "-my-1.5",
  reach,
)
const chip = cn(
  "inline-flex h-8 min-w-hit flex-1 items-center justify-center gap-1.25 rounded-pill px-2.5 text-sub font-semibold",
  pressInside,
)

/** One emoji and how many chose it. It bounces when it comes and when I choose it; the ones that were there stand still. */
const Reaction = ({
  picked,
  still,
  label,
  disabled,
  onClick,
  children,
}: {
  picked: boolean
  still: boolean
  label: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) => {
  const scale = useValue(still ? 1 : 0.3)
  const [moving, setMoving] = useState(!still)
  const was = useRef(still ? picked : null)
  useEffect(() => {
    if (was.current === picked) return
    // Taken back: it only changes its color.
    const plays = was.current === null || picked
    was.current = picked
    if (!plays) return
    if (scale.get() === 1) scale.set(0.7)
    setMoving(true)
    void spring(scale, 1, bounce).then((rested) => rested && setMoving(false))
  }, [picked])
  return (
    // Only what is in the button moves: VoiceOver doesn't find a button that grew into its place.
    <button
      type="button"
      aria-pressed={picked}
      aria-label={label}
      disabled={disabled}
      className={button}
      onClick={() => {
        haptic("select")
        onClick()
      }}
    >
      <span
        aria-hidden="true"
        className={cn("inline-flex flex-1", !moving && atRest)}
        motion={{ scale, opacity: fadeOf(scale) }}
      >
        <span className={cn(chip, picked ? "bg-accent text-accent-ink" : "talk-chip")}>{children}</span>
      </span>
    </button>
  )
}

/** The reactions on a message, and the way to add another. Nothing on a message that has none. */
export const Reactions = ({
  m,
  store,
  act,
  onAdd,
  className,
}: {
  m: Message
  store: Store
  act: MessageActions
  /** Opens the message's menu, whose top row has more. */
  onAdd?: ((from: unknown) => void) | undefined
  className?: string
}) => {
  // Whatever is there when the message is drawn stands still, scrolling back to it too.
  const drawn = useRef(false)
  useEffect(() => {
    drawn.current = true
  }, [])
  const may = canIn(store, m.conversationId, "React")
  const reactions = shownReactions(store, m)
  if (reactions.length === 0) return null
  return (
    <div className={cn("flex flex-wrap gap-x-1.5", className, row)}>
      {reactions.map((r) => {
        const picked = r.memberIds.some((id) => sameId(id, store.me?.person.id))
        return (
          <Reaction
            key={reactionKey(r)}
            still={!drawn.current}
            picked={picked}
            disabled={!may}
            label={`${r.sticker ? `:${r.sticker.name}:` : r.emoji} ${r.memberIds.length}`}
            onClick={() => (r.sticker ? act.reactSticker(m.id, r.sticker, !picked) : act.react(m.id, r.emoji, !picked))}
          >
            {r.sticker ? <StickerPicture sticker={r.sticker} size={22} /> : <span>{r.emoji}</span>}
            <span>{r.memberIds.length}</span>
          </Reaction>
        )
      })}
      {may && onAdd ? (
        <button
          type="button"
          aria-label={t("talk.addReaction")}
          aria-haspopup="dialog"
          className={button}
          onClick={(e) => onAdd(e.currentTarget)}
        >
          <span aria-hidden="true" className={cn(chip, "talk-chip")}>
            <Icon name="smile" size={18} />
          </span>
        </button>
      ) : null}
    </div>
  )
}

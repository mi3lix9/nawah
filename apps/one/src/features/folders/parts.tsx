// Small parts the folder pages share: a chat's photo by its row, and a row that drags to a new place.
import { homeRowTitle } from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { Gestures, useGesture } from "one/gestures"
import { type ReactNode, useState } from "react"
import { Avatar, cn, Icon } from "../../ui/index.ts"
import { BotAvatar, GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"

export const ChatAvatar = ({ row, size }: { row: HomeRow; size: number }) => {
  if (row.type === "group") return <GroupAvatar group={row.group} size={size} />
  const bot = row.members.bots[0]
  if (row.conversation.kind === "bot-chat" && bot) return <BotAvatar bot={bot.bot} size={size} />
  const person = row.members.people[0]
  if (person) return <PersonAvatar person={person.person} size={size} />
  const title = homeRowTitle(row)
  return <Avatar name={title} color={colorFor(title)} size={size} />
}

/** An emoji, or an icon, on a soft square: a folder's lead. */
export const FolderIcon = ({ emoji, size = 32 }: { emoji: string | null; size?: number }) => (
  <span
    aria-hidden="true"
    className="flex shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)]"
    style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}
  >
    {emoji ?? <Icon name="folder" size={Math.round(size * 0.55)} />}
  </span>
)

/**
 * One row of a list that reorders by its grip: drag it (mouse or touch), or focus the grip and press ↑ / ↓.
 * `height` is every row's height, so a drag lands by whole rows. `onMove(to)` gets the new index.
 */
export const DragRow = ({
  index,
  count,
  height,
  label,
  onMove,
  children,
}: {
  index: number
  count: number
  height: number
  /** The grip's name for screen readers ("Drag Work to reorder"). */
  label: string
  onMove: (to: number) => void
  children: ReactNode
}) => {
  const [dy, setDy] = useState<number | null>(null)
  const drop = (by: number) => {
    const to = Math.max(0, Math.min(count - 1, index + by))
    if (to !== index) onMove(to)
  }
  const handle = useGesture(
    Gestures.pan({
      onStart: () => setDy(0),
      onChange: (e) => setDy(e.translation.y),
      onEnd: (e) => {
        setDy(null)
        drop(Math.round(e.translation.y / height))
      },
    }),
  )
  return (
    <li
      className={cn(
        "relative flex items-center border-b border-[var(--rule)] bg-[var(--bg)] last:border-b-0",
        dy !== null && "z-10 shadow-[var(--shadow)]",
      )}
      style={{ height, ...(dy !== null ? { transform: `translateY(${dy}px)` } : {}) }}
    >
      <button
        ref={handle}
        type="button"
        aria-label={label}
        style={{ touchAction: "none" }}
        className="flex h-full w-9 shrink-0 cursor-grab items-center justify-center text-[var(--muted)] outline-none hover:text-[var(--ink)] focus-visible:text-[var(--accent)] active:cursor-grabbing"
        onKeyDown={(k) => {
          if (k.key !== "ArrowUp" && k.key !== "ArrowDown") return
          k.preventDefault()
          drop(k.key === "ArrowUp" ? -1 : 1)
        }}
      >
        <Icon name="grip" size={16} />
      </button>
      {children}
    </li>
  )
}

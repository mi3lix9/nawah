import type { Dot } from "@nawah/ui/names"
import type { ReactNode } from "react"
import { Photo } from "./Photo.tsx"
import { dotColor } from "./StatusDot.tsx"

export interface AvatarProps {
  name: string
  color: string
  /** round for people and Bots, a rounded square for Groups. */
  shape?: "round" | "square"
  size?: number
  dot?: Dot | null
  bot?: boolean
  /** Bot header: the avatar's ring is the state (avatar-as-status). */
  ring?: Dot | null
  emoji?: string | null
  /** An image URL shown instead of the initials; `alt` names it (decorative without). */
  photo?: string | null
  alt?: string
  /** A character drawn at this size, over a circle of `color`, instead of the photo or the initials. */
  face?: ((size: number) => ReactNode) | null
}

/** The older props of `Photo`. */
export const Avatar = ({ shape, bot, dot, ring, photo, size = 40, alt, ...p }: AvatarProps) => (
  <Photo
    {...p}
    size={size}
    kind={shape === "square" ? "group" : bot ? "bot" : "person"}
    presence={dot ?? null}
    ring={ring ? dotColor[ring] : null}
    src={photo ?? null}
    {...(alt ? { alt } : {})}
  />
)

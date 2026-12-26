import { initials, type Dot } from "@nawah/ui/names"
import type { ReactNode } from "react"
import { Icon } from "./Icon.tsx"
import { StatusDot, dotColor } from "./StatusDot.tsx"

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

export function Avatar({ name, color, shape, size = 40, dot, bot, ring, emoji, photo, alt, face }: AvatarProps) {
  const radius = shape === "square" ? Math.round(size * 0.28) : 9999
  const boxShadow = ring ? `0 0 0 2px var(--bg), 0 0 0 4px ${dotColor[ring]}` : undefined
  return (
    <span
      className="relative inline-flex shrink-0"
      style={{ width: size, height: size }}
      aria-hidden={(photo || face) && alt ? undefined : true}
    >
      {face ? (
        <span
          role={alt ? "img" : undefined}
          aria-label={alt || undefined}
          className="flex h-full w-full items-center justify-center"
          style={{ borderRadius: radius, background: color, boxShadow }}
        >
          {face(Math.round(size * 0.86))}
        </span>
      ) : photo ? (
        <img
          src={photo}
          alt={alt ?? ""}
          width={size}
          height={size}
          className="h-full w-full object-cover"
          style={{ borderRadius: radius, boxShadow }}
        />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center font-semibold text-white select-none"
          style={{
            borderRadius: radius,
            background: color,
            fontSize: Math.round(size * (emoji ? 0.5 : 0.38)),
            boxShadow,
          }}
        >
          {emoji ?? (bot ? <Icon name="bot" size={Math.round(size * 0.5)} /> : initials(name))}
        </span>
      )}
      {dot ? (
        <span className="absolute" style={{ insetInlineEnd: -1, bottom: -1 }}>
          <StatusDot dot={dot} size={Math.max(9, Math.round(size * 0.27))} />
        </span>
      ) : null}
    </span>
  )
}

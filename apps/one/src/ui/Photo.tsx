import { dotLabel, type Dot, initials } from "@nawah/ui/names"
import { type } from "@nawah/ui/tokens"
import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"
import { dotColor } from "./StatusDot.tsx"

export interface PhotoProps {
  name: string
  color: string
  /** People are round, Groups a rounded square, Bots a character on a circle. */
  kind?: "person" | "group" | "bot"
  /** Pixels; without it the size of a list row's photo (`--photo`), which follows the layout. */
  size?: number
  src?: string | null
  emoji?: string | null
  /** A drawn character at this size, instead of the photo or the initials. */
  face?: ((size: number) => ReactNode) | null
  /** A story: `new` in the accent, `seen` in grey. A state's own color: any CSS color. */
  ring?: "new" | "seen" | (string & {}) | null
  presence?: Dot | null
  /** Names the photo where nothing beside it does. */
  alt?: string
}

/** The app's fonts have a one-color drawing of some emoji; a photo wants the colored one. */
const COLOR_EMOJI =
  process.env.ONE_PLATFORM === "web"
    ? { fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif' }
    : {}

/** Who or what it is. The name is beside it nearly everywhere, so it is silent for a screen reader unless `alt` is set. */
export function Photo({ name, color, kind = "person", size, src, emoji, face, ring, presence, alt }: PhotoProps) {
  const px = size ?? 48
  const box = size ?? "var(--photo)"
  const line = ring === "new" ? "var(--accent)" : ring === "seen" ? "var(--control)" : ring
  const named = [alt, presence ? dotLabel(presence) : null].filter(Boolean).join(", ")
  const text = px >= 72 ? "page" : px >= 44 ? "name" : px >= 32 ? "meta" : "tiny"
  const dot = Math.min(18, Math.max(9, Math.round(px * 0.22)))
  return (
    <span
      className="relative inline-flex shrink-0"
      style={{ width: box, height: box }}
      {...(alt ? { role: "img" as const, "aria-label": named } : { "aria-hidden": true })}
    >
      <span
        className={cn(
          "flex h-full w-full items-center justify-center overflow-hidden font-semibold text-on-color select-none",
          { page: "text-page", name: "text-name", meta: "text-meta", tiny: "text-tiny" }[text],
        )}
        style={{
          // The photo keeps its size when the reader's text grows, and so do the initials in it.
          fontSize: type[text],
          borderRadius: kind === "group" ? "30%" : 9999,
          background: color,
          boxShadow: line ? `0 0 0 2px var(--bg), 0 0 0 4px ${line}` : undefined,
        }}
      >
        {face ? (
          face(Math.round(px * 0.86))
        ) : src ? (
          <img src={src} alt="" className="h-full w-full object-cover" />
        ) : emoji ? (
          <span style={{ fontSize: Math.round(px * 0.56), ...COLOR_EMOJI }}>{emoji}</span>
        ) : kind === "bot" ? (
          <Icon name="bot" size={Math.round(px * 0.5)} />
        ) : (
          initials(name)
        )}
      </span>
      {presence ? (
        <span
          className="absolute -end-0.5 -bottom-0.5 rounded-pill border-2 border-bg"
          style={{ width: dot + 4, height: dot + 4, background: dotColor[presence] }}
        />
      ) : null}
    </span>
  )
}

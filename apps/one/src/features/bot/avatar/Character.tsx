// A Bot's character on Android and iOS: always still, drawn flat, so a list of them stays light.
import { avatarFrame } from "open-bot-avatar"
import { useMemo } from "react"
import { type CharacterProps, inkOn } from "./draw.ts"

const matrix = (m: ReadonlyArray<number>) => `matrix(${m.map((n) => Math.round(n * 1000) / 1000).join(" ")})`

export const Character = ({ avatar: { definition, color }, size }: CharacterProps) => {
  const frame = useMemo(
    () => avatarFrame(definition, { color, eyeColor: inkOn(color), depth: size < 60 ? 0 : 6 }),
    [definition, color, size],
  )
  const paths = new Map(frame.paths.map((p) => [p.id, p]))
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <g transform={matrix(frame.root)}>
        {frame.shapes.map((s) => {
          if (s.kind === "slice") {
            const path = paths.get(s.path)!
            return (
              <path
                key={s.key}
                d={path.d}
                fill={frame.color}
                fillRule={path.evenOdd ? "evenodd" : "nonzero"}
                transform={matrix(s.matrix)}
              />
            )
          }
          // At rest the eyes are pills; the other marks belong to states that aren't drawn here.
          if (s.kind !== "eye" || s.mark.shape !== "pill") return null
          const { x, y, width, height, radius } = s.mark
          return (
            <rect
              key={s.key}
              x={x}
              y={y}
              width={width}
              height={height}
              rx={radius}
              fill={frame.ink}
              transform={matrix(s.matrix)}
            />
          )
        })}
      </g>
    </svg>
  )
}

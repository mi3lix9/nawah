import { useEffect, useState } from "react"
import { useValue, type Value } from "one/values"
import { fadeOf, snappy, spring } from "../../motion/index.ts"
import { t } from "../../i18n.ts"
import { Badge, cn, Icon, press } from "../../ui/index.ts"
import { GlassFill } from "../../ui/GlassFill"

/** The way back to the newest message, over the composer, with how many new ones are below. */
export const JumpButton = ({
  shown,
  newer,
  bottom,
  shift,
  onClick,
}: {
  shown: boolean
  newer: number
  /** The composer's height. */
  bottom: number
  /** How much lower than that it is drawn, while the composer is on its way. */
  shift: Value<number>
  onClick: () => void
}) => {
  const scale = useValue(shown ? 1 : 0)
  const [drawn, setDrawn] = useState(shown)
  if (shown && !drawn) setDrawn(true)
  useEffect(() => {
    void spring(scale, shown ? 1 : 0, snappy).then((there) => there && !shown && setDrawn(false))
  }, [shown])
  if (!drawn) return null
  return (
    <div
      className="absolute end-3 z-10"
      style={{ bottom: bottom + 12 }}
      motion={{ scale, translateY: shift, opacity: fadeOf(scale) }}
      inert={!shown}
    >
      <button
        type="button"
        data-jump=""
        data-glass=""
        aria-label={newer > 0 ? t("talk.newestWith", { count: newer }) : t("talk.newest")}
        className={cn("glass relative flex h-12 w-12 items-center justify-center rounded-pill text-ink", press)}
        onClick={onClick}
      >
        <GlassFill />
        <Icon name="arrowDown" size={22} />
      </button>
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-2.5 flex justify-center">
        <Badge shown={newer > 0} count={newer} label={String(newer)} />
      </span>
    </div>
  )
}

import type { ReactNode } from "react"
import { GlassFill } from "../../ui/GlassFill"

/** In the composer's place: why nobody can write here now, and what can be done about it. */
export const Gate = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div
    role="group"
    aria-label={title}
    data-gate=""
    data-glass=""
    className="glass relative mx-2 mb-2 flex flex-col items-center gap-1 rounded-card p-4 text-center"
  >
    <GlassFill strong radius={22} />
    <h2 className="relative m-0 text-name leading-tight font-semibold wrap-anywhere">{title}</h2>
    <p className="relative m-0 max-w-105 text-sub text-ink-2">{text}</p>
    {children ? <div className="relative flex flex-wrap justify-center gap-2 pt-2">{children}</div> : null}
  </div>
)

// What a Bot gets, above the button that makes or adds it (specs/bot-consent/SPEC.md §2): plain sentences worked out in
// @nawah/client (botPowers.ts).
import type { Power } from "@nawah/client"
import { cn, Icon } from "../../ui/index.ts"

export const Powers = ({
  title,
  powers,
  className,
}: {
  title: string
  powers: ReadonlyArray<Power>
  className?: string
}) => (
  <section data-powers="" className={cn("flex flex-col gap-2", className)}>
    <h4 className="m-0 px-1 text-sub font-semibold">{title}</h4>
    <ul aria-label={title} className="m-0 flex list-none flex-col gap-2.5 rounded-card bg-surface-2 p-4">
      {powers.map((p) => (
        <li key={p.text} className="flex items-start gap-3 text-sub leading-snug">
          <Icon name={p.icon} size={20} className={cn("mt-0.5", p.strong ? "text-warn" : "text-ink-2")} />
          <span className={cn("min-w-0 flex-1 wrap-anywhere", p.strong && "font-semibold")}>{p.text}</span>
        </li>
      ))}
    </ul>
  </section>
)

import type { ReactNode } from "react"
import { Icon, type IconName } from "./Icon.tsx"

/** Nothing here yet: what belongs here, and the one button that starts it. */
export function Empty({
  icon,
  title,
  text,
  action,
  alert = false,
}: {
  icon?: IconName
  title: string
  text?: ReactNode
  action?: ReactNode
  alert?: boolean
}) {
  return (
    <div
      {...(alert ? { role: "alert" as const } : {})}
      className="m-auto flex w-full max-w-95 flex-col items-center gap-2 p-8 text-center"
    >
      {icon ? <Icon name={icon} size={30} className="text-(--ink-2)" /> : null}
      <h2 className="m-0 text-title leading-tight font-bold wrap-anywhere text-(--ink)">{title}</h2>
      {text ? <p className="m-0 text-sub wrap-anywhere text-(--muted)">{text}</p> : null}
      {action ? <div className="pt-3">{action}</div> : null}
    </div>
  )
}

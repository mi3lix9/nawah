// Native: One has no Lottie player, so each animation shows as a still icon that names its slide.
import { Icon, type IconName } from "../../ui/index.ts"
import type { LottieProps } from "./Lottie.web.tsx"

const ICONS: Record<string, IconName> = {
  "s1-chats": "chat",
  "s2-threads": "thread",
  "s3-bot": "bot",
  "s4-approve": "shieldCheck",
  "celebrate-success": "check",
}

export function Lottie({ name, className }: LottieProps) {
  const icon = ICONS[name]
  return (
    <div aria-hidden="true" className={`${className ?? ""} flex items-center justify-center text-[var(--accent)]`}>
      {icon ? <Icon name={icon} size={96} /> : null}
    </div>
  )
}

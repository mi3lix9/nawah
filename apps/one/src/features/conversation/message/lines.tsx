// What stands between messages: a day, "2 new messages", a new conversation with a Bot, a hidden message.
import { dayLabel, newMessagesLabel } from "@nawah/client"
import type { ReactNode } from "react"
import { setUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { cn, Icon, press } from "../../../ui/index.ts"
import { GlassFill } from "../../../ui/GlassFill"

/** Words on a small piece of glass over the wallpaper. `floats`: over the messages. */
export const Pill = ({
  className,
  floats = false,
  children,
}: {
  className?: string
  floats?: boolean
  children: ReactNode
}) => (
  <span
    data-glass=""
    className={cn(
      "talk-pill relative inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-pill px-3 py-1 text-center text-meta font-medium text-ink-2",
      className,
    )}
  >
    <GlassFill line={!floats} />
    <span className="relative min-w-0">{children}</span>
  </span>
)

/** One line in the messages' column. */
export const Line = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cn("mx-auto flex w-full max-w-column justify-center px-3 py-0.75", className)}>{children}</div>
)

export const DayLine = ({ at }: { at: number }) => (
  <Line className="pt-3 pb-2">
    <Pill>{dayLabel(at, Date.now())}</Pill>
  </Line>
)

/** "2 replies" under a Thread's first message. */
export const CountLine = ({ children }: { children: ReactNode }) => (
  <Line className="pt-3 pb-2">
    <Pill>{children}</Pill>
  </Line>
)

/** Over the first message I haven't read. */
export const UnreadLine = ({ count }: { count: number }) => (
  <Line className="pt-3 pb-2">
    <span data-unread="">
      <Pill className="font-semibold text-accent-text">{newMessagesLabel(count)}</Pill>
    </span>
  </Line>
)

/** A Bot chat without Threads started over here. */
export const NewConversationLine = () => (
  <Line className="py-3">
    <span data-divider="new-conversation">
      <Pill>{t("botChat.startedFresh")}</Pill>
    </span>
  </Line>
)

/** A message from someone I blocked: one quiet line, and Show. */
export const BlockedLine = ({ id }: { id: string }) => (
  <Line>
    <span
      data-glass=""
      data-blocked=""
      className="talk-pill relative inline-flex min-w-0 items-center gap-1.5 rounded-pill ps-3 text-meta text-ink-2"
    >
      <GlassFill line />
      <Icon name="ban" size={14} className="relative" />
      <span className="relative min-w-0">{t("blocked.message")}</span>
      <button
        type="button"
        className={cn(
          "relative flex min-h-hit items-center justify-center rounded-pill px-3 font-semibold text-accent-text",
          press,
        )}
        onClick={() => setUi((u) => ({ shownBlocked: [...u.shownBlocked, id] }))}
      >
        {t("blocked.show")}
      </button>
    </span>
  </Line>
)

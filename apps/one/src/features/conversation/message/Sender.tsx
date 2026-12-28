// Who wrote it, in a Room: their name in their color over the first bubble of a run, their photo beside the last.
import { sameId, type Store, type Who } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { nameColor } from "@nawah/ui/theme"
import type { ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { BotTag, cn, press } from "../../../ui/index.ts"
import { hoverSender, leaveSender } from "../MembersPanel.tsx"
import type { MessageActions } from "./actions.ts"
import { reachName } from "./reach.ts"

const web = process.env.ONE_PLATFORM === "web"

/** Opens their profile; resting a mouse on it shows their card. */
export const SenderButton = ({
  who,
  act,
  className,
  tab = true,
  children,
}: {
  who: Who
  act: MessageActions
  className?: string
  /** False for the photo: the name says the same. */
  tab?: boolean
  children: ReactNode
}) => (
  <button
    type="button"
    {...(tab
      ? { "aria-label": t("members.profileOf", { name: who.name }) }
      : { "aria-hidden": true as const, tabIndex: -1 })}
    data-sender-open={who.id}
    className={cn(press, className)}
    onClick={() => act.profile(who.id)}
    {...(process.env.ONE_PLATFORM === "web"
      ? {
          // Moved, not entered: a page that opens under a mouse at rest shows no card.
          onPointerMove: (e: { clientX: number; clientY: number; pointerType: string }) =>
            e.pointerType === "mouse" && hoverSender(who.id, e.clientX, e.clientY),
          onPointerLeave: (e: { pointerType: string }) => e.pointerType === "mouse" && leaveSender(),
        }
      : {})}
  >
    {children}
  </button>
)

export const SenderLine = ({ m, who, store, act }: { m: Message; who: Who; store: Store; act: MessageActions }) => {
  const groupId = store.conversations[m.conversationId]?.conversation.groupId
  const role = groupId ? store.groups[groupId]?.members.find((r) => sameId(r.memberId, m.authorId))?.role : undefined
  return (
    <div
      data-sender=""
      className={cn(
        "relative z-1 flex min-w-0 items-center gap-1.5 text-sub leading-snug font-semibold",
        // On a phone the name is 44 to press, over the bubble's edge and the top of the first line: it takes 24.
        web ? "mb-px" : "-mt-2.5 -mb-2.25",
      )}
    >
      <SenderButton
        who={who}
        act={act}
        className={cn("relative min-w-hit text-start", web ? "min-h-6" : "flex min-h-hit items-center", reachName)}
      >
        <span
          dir="auto"
          className={cn("block truncate hover:underline", who.bot && "text-bot")}
          style={who.bot ? undefined : { color: nameColor(who.color) }}
        >
          {who.name}
        </span>
      </SenderButton>
      {who.bot ? <BotTag /> : null}
      {!who.bot && role && role !== "member" ? (
        <span className="ms-auto shrink-0 ps-2 text-label font-normal text-muted">{t(`role.${role}`)}</span>
      ) : null}
    </div>
  )
}

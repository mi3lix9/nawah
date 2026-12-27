// Over the chats: how many things wait for me, and the way to the Inbox.
import { Link } from "one"
import { inboxHref } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, press } from "../../ui/index.ts"
import { needsOf } from "./waiting.ts"

export const NeedCard = () => {
  const needs = needsOf(useSessionState().store)
  if (needs.all === 0) return null
  const parts = [
    needs.approvals ? t("need.approvals", { count: needs.approvals }) : null,
    needs.mentions ? t("need.mentions", { count: needs.mentions }) : null,
    needs.others ? t("need.others", { count: needs.others }) : null,
  ].filter(Boolean)
  return (
    <Link href={inboxHref as never} asChild>
      <a
        href={inboxHref}
        className={cn(
          "mx-3 mt-1 mb-2 flex min-h-13 items-center gap-3 rounded-control bg-warn-soft px-3 py-2 text-sub text-ink",
          press,
        )}
      >
        <Icon name="bell" size={22} className="text-warn" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-bold">{t("need.title", { count: needs.all })}</span>
          <span className="text-ink-2">{parts.join(" · ")}</span>
        </span>
        <Icon name="chevronRight" size={20} className="rtl:-scale-x-100" />
      </a>
    </Link>
  )
}

/** The same on a phone on its side, where every line above the chats is a chat less. */
export const NeedChip = () => {
  const needs = needsOf(useSessionState().store)
  if (needs.all === 0) return null
  return (
    <Link href={inboxHref as never} asChild>
      <a href={inboxHref} className={cn("flex min-h-hit shrink-0 items-center", press)}>
        <span className="flex h-9 items-center gap-1.5 rounded-pill bg-warn-soft px-3 text-sub font-bold text-warn">
          <Icon name="bell" size={18} />
          <span aria-hidden="true">{needs.all}</span>
          <span className="sr-only">{t("need.title", { count: needs.all })}</span>
        </span>
      </a>
    </Link>
  )
}

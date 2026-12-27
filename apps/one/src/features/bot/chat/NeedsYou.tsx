// "1 Approval waiting · Show", over the composer while its card is out of sight: further up, in another Thread, or in a
// Room. Owner only.
import { pendingApprovalsFor, sameId } from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import { conversationHref, navigate, openThread } from "../../../app/nav.ts"
import { setUi, useUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { cn, Icon } from "../../../ui/index.ts"
import { press } from "../../../ui/press.ts"
import { scrollToId } from "../../conversation/reveal.ts"
import { useWhilePressed } from "../turn/Held.tsx"
import { threadOfCard } from "../turn/steps.ts"
import { focusIn, useOnScreen } from "./onScreen"

export const NeedsYou = ({ bot: b, conversationId }: { bot: BotWithStatus; conversationId: string }) => {
  // It comes and goes over the messages, so it would move a card too.
  const { store } = useWhilePressed(useSessionState())
  const open = useUi((u) => u.threadRootId)
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const pending = mine ? pendingApprovalsFor(store, b.bot.id) : []
  const first = pending.find((a) => a.conversationId === conversationId) ?? pending[0]
  const id = first ? `approval-${first.id}` : null
  const root = first ? threadOfCard(store, first.id) : null
  const seen = useOnScreen(id, first?.conversationId === conversationId && root === open)
  if (!first || id === null || seen) return null
  const show = () => {
    if (first.conversationId !== conversationId) {
      void navigate(conversationHref(first.conversationId))
      if (root) openThread(root)
    } else if (root !== null && root !== open) setUi({ threadRootId: root, threadRename: null })
    // Another Thread is drawn first.
    setTimeout(() => {
      scrollToId(id)
      focusIn(id)
    }, 60)
  }
  return (
    <button
      type="button"
      className={cn(
        "relative z-10 mx-3 mb-1.5 flex min-h-hit items-center gap-2 self-stretch rounded-pill border border-warn bg-warn-soft px-4 text-start text-sub font-semibold text-ink",
        press,
      )}
      onClick={show}
    >
      <Icon name="shield" size={20} className="text-warn" />
      <span className="min-w-0 flex-1 truncate">{t("chat.waiting", { count: pending.length })}</span>
      <span className="text-accent-text">{t("apv.show")}</span>
    </button>
  )
}

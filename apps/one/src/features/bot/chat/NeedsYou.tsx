// "1 Approval waiting · Show", over the composer while its card is out of sight: further up, in another Thread, or in a
// Room. Owner only.
import { pendingApprovalsFor, sameId, type Store } from "@nawah/client"
import type { Approval, BotWithStatus } from "@nawah/contracts"
import { conversationHref, navigate, openThread } from "../../../app/nav.ts"
import { setUi, useUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Appear, cn, Icon } from "../../../ui/index.ts"
import { press } from "../../../ui/press.ts"
import { useLineRaise } from "../../conversation/composer/raise.tsx"
import { scrollToId } from "../../conversation/reveal.ts"
import { useWhilePressed } from "../turn/Held.tsx"
import { threadOfCard } from "../turn/steps.ts"
import { focusIn, useOnScreen } from "./onScreen"

/** Where the card is: its Thread, or null in a chat's main flow; undefined while the card itself isn't here yet. */
const placeOf = (store: Store, a: Approval): string | null | undefined => {
  const root = threadOfCard(store, a.id)
  if (root !== null) return root
  return store.messages[a.conversationId]?.some((m) => m.ref === a.id) ? null : undefined
}

export const NeedsYou = ({ bot: b, conversationId }: { bot: BotWithStatus; conversationId: string }) => {
  const { store } = useSessionState()
  const open = useUi((u) => u.threadRootId)
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const pending = mine ? pendingApprovalsFor(store, b.bot.id) : []
  const first = pending.find((a) => a.conversationId === conversationId) ?? pending[0]
  const place = first && placeOf(store, first)
  const here = first?.conversationId === conversationId && (place === undefined || place === open)
  const seen = useOnScreen(first ? `approval-${first.id}` : null, here, place !== undefined)
  // It comes and goes over the messages, so it would move a card that is being pressed.
  const now = useWhilePressed({ shown: first !== undefined && !seen, first, place, count: pending.length })
  const box = useLineRaise(now.shown)
  return (
    <div ref={box} className={cn("relative shrink-0", now.shown && "h-12.5")}>
      <Appear shown={now.shown} scale={0.96} y={20} className="absolute inset-x-3 bottom-1.5 z-10">
        {now.first ? (
          <Line first={now.first} root={now.place ?? null} count={now.count} conversationId={conversationId} />
        ) : null}
      </Appear>
    </div>
  )
}

const Line = ({
  first,
  root,
  count,
  conversationId,
}: {
  first: Approval
  root: string | null
  count: number
  conversationId: string
}) => {
  const open = useUi((u) => u.threadRootId)
  const id = `approval-${first.id}`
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
        "flex min-h-hit w-full items-center gap-2 rounded-pill border border-warn bg-warn-soft px-4 text-start text-sub font-semibold text-ink",
        press,
      )}
      onClick={show}
    >
      <Icon name="shield" size={20} className="text-warn" />
      <span className="min-w-0 flex-1 truncate">{t("chat.waiting", { count })}</span>
      <span className="text-accent-text">{t("apv.show")}</span>
    </button>
  )
}

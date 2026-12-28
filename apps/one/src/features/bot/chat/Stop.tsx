// Stop ends a Bot's turn. While it works in what is open, Stop is in the message box, in the microphone's place, until I
// write; in the header when the box can't have it: the turn is in another Thread, or waits for my OK.
import { botStateFor, sameId, type Store, type ToStop, turnToStop } from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Button, Icon, useToast } from "../../../ui/index.ts"
import { focusComposer } from "../../conversation/composer/send.ts"
import { touchKeyboard } from "../../conversation/composer/touch" // no extension: the platform file wins

const stateOf = (store: Store, b: BotWithStatus) => (botStateFor(store, b.bot.id) ?? b.status).state

/** The turn of mine that Stop ends; `open` as in `turnToStop`. */
export const myTurn = (store: Store, b: BotWithStatus, conversationId: string, open: string | null): ToStop | null =>
  sameId(b.bot.ownerId, store.me?.person.id) ? turnToStop(store, conversationId, b.bot.id, open) : null

/** The message box has Stop for this turn, so the header hasn't. */
export const inBox = (store: Store, b: BotWithStatus, turn: ToStop | null) =>
  turn !== null && turn.threadId === null && stateOf(store, b) !== "needs-you"

const useStop = (botId: string, turnId: string) => {
  const session = useSession()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const stop = () => {
    setBusy(turnId)
    return session
      .call("bots.stop", { botId: botId as never, turnId: turnId as never })
      .catch((e: Error) => toast(e.message))
      .finally(() => setBusy(null))
  }
  return { busy: busy === turnId, stop }
}

export const HeaderStop = ({ botId, turnId, label }: { botId: string; turnId: string; label: string }) => {
  const { busy, stop } = useStop(botId, turnId)
  return (
    <Button
      aria-label={label}
      className="min-w-hit shrink-0 gap-1.5 px-3 text-headsub text-danger"
      busy={busy}
      onClick={() => void stop()}
    >
      <Icon name="stop" size={18} />
      {/* The Bot's name needs the room on the smallest phones. */}
      <span className="max-[359px]:sr-only">{t("header.stop")}</span>
    </Button>
  )
}

const BoxStop = ({ botId, turnId, name, box }: { botId: string; turnId: string; name: string; box: string }) => {
  const { busy, stop } = useStop(botId, turnId)
  return (
    <Button
      variant="main"
      aria-label={t("header.stopNamed", { name })}
      className="h-13 shrink-0 gap-2 rounded-pill px-5"
      busy={busy}
      onClick={() => {
        // The button goes with the turn; what I want instead is written next.
        if (!touchKeyboard()) focusComposer(box)
        void stop()
      }}
    >
      <Icon name="stop" size={18} />
      {t("header.stop")}
    </Button>
  )
}

/** For the composer under `box`: what stands in the microphone's place, or null for the microphone. */
export const boxStop = (
  store: Store,
  b: BotWithStatus | undefined,
  conversationId: string,
  open: string,
  box: string,
): ReactNode => {
  const turn = b ? myTurn(store, b, conversationId, open) : null
  return b && turn && inBox(store, b, turn) ? (
    <BoxStop botId={b.bot.id} turnId={turn.turnId} name={b.bot.displayName} box={box} />
  ) : null
}

// Under my message, until the Bot begins: it has it, it reads it next, or its computer is off and what to do about that.
import { directory, waitingOn, type Store, whoOf } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useRef, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Icon, Sheet, useToast } from "../../../ui/index.ts"
import { ownerOf } from "./steps.ts"
import { Live } from "./Turn.tsx"

const Awake = ({ botId, bot, computer }: { botId: string; bot: string; computer: string }) => {
  const [open, setOpen] = useState(false)
  const from = useRef<HTMLButtonElement>(null)
  return (
    <>
      <Button ref={from} className="flex-auto" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {t("wait.awake")}
      </Button>
      <Sheet
        open={open}
        onCancel={() => setOpen(false)}
        label={t("wait.awakeTitle", { computer })}
        title={t("wait.awakeTitle", { computer })}
        anchor={from}
        className="md:w-90"
        foot={
          <Button
            wide
            onClick={() => {
              setOpen(false)
              openSheet({ _tag: "BotSettings", botId, tab: "general", move: true })
            }}
          >
            {t("wait.move", { bot })}
          </Button>
        }
      >
        <ol className="m-0 flex list-none flex-col gap-3 px-5 pb-2 text-sub">
          {[t("wait.awake1"), t("wait.awake2"), t("wait.awake3", { bot })].map((words, i) => (
            <li key={i} className="flex gap-3">
              <span className="font-semibold text-muted tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">{words}</span>
            </li>
          ))}
        </ol>
      </Sheet>
    </>
  )
}

export const WaitingRow = ({ m, botId, why }: { m: Message; botId: string; why: "off" | "next" | "starting" }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const { mine, owner, computer } = ownerOf(store, botId)
  const bot = iso(whoOf(directory(store), botId).name)
  if (why !== "off")
    return (
      <div className="mx-auto flex w-full max-w-column px-3 pt-2">
        <p
          role="status"
          className="m-0 flex min-h-hit w-full max-w-160 items-center gap-2 rounded-bubble bg-bubble px-4 text-sub font-medium text-muted"
        >
          {why === "next" ? <Icon name="clock" size={18} /> : <Live />}
          {t(why === "next" ? "wait.next" : "turn.starting", { bot })}
        </p>
      </div>
    )
  return (
    <div className="mx-auto flex w-full max-w-column px-3 pt-2">
      <div className="flex w-full max-w-120 flex-col gap-3 rounded-bubble bg-bubble p-4 text-bubble-ink">
        <div role="status" className="flex items-start gap-3">
          <Icon name="laptop" size={22} className="mt-px text-ink-2" />
          <div className="flex min-w-0 flex-1 flex-col">
            <p className="m-0 text-name font-semibold">{t(mine ? "wait.off" : "wait.offTheirs", { bot, computer })}</p>
            <p className="m-0 text-sub text-muted">{t(mine ? "wait.offMine" : "wait.offAsk", { owner })}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {mine ? <Awake botId={botId} bot={bot} computer={computer} /> : null}
          <Button
            className="flex-auto"
            busy={busy}
            onClick={() => {
              setBusy(true)
              // A deleted message is never run (server: Bot.pump).
              session
                .call("messages.delete", { messageId: m.id })
                .catch((e: Error) => toast(e.message))
                .finally(() => setBusy(false))
            }}
          >
            {t("wait.cancel")}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** The messages a Bot was seen to begin on: its reply takes the place of the row that said so. */
const waited = new Set<string>()
const rowOf = (messageId: string) => `bot-waits-${messageId}`
export const isWaitingRow = (key: string) => key.startsWith("bot-waits-")
/** The row a reply to this message goes on in, if there was one. */
export const waitedRow = (messageId: string) => (waited.has(messageId) ? rowOf(messageId) : undefined)

/** The row under a Bot chat's messages, for `useTailRows`; null when nothing waits. */
export const waitingRow = (store: Store, conversationId: string, list: ReadonlyArray<Message>) => {
  const waits = waitingOn(store, conversationId, list)
  if (!waits) return null
  waited.add(waits.message.id)
  return {
    key: rowOf(waits.message.id),
    node: <WaitingRow m={waits.message} botId={waits.botId} why={waits.why} />,
  }
}

// How much a chat tells me: everything, what means me, or nothing.
import type { ChatRef, NotifyLevel } from "@nawah/contracts"
import { homeRowRef } from "@nawah/client"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Choice, Note, Sheet, useToast } from "../../ui/index.ts"

export const ChatLevel = ({
  open,
  onClose,
  chat,
  name,
}: {
  open: boolean
  onClose: () => void
  chat: ChatRef
  name: string
}) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const toast = useToast()
  /** Picked here, until the chat list says the same. */
  const [picked, setPicked] = useState<NotifyLevel | null>(null)
  const row = store.home.find((r) => homeRowRef(r)._tag === chat._tag && homeRowRef(r).id === chat.id)
  const offline = connection === "offline"
  const pick = (level: NotifyLevel) => {
    if (offline) return
    setPicked(level)
    session.call("chats.setLevel", { chat, level: level === "all" ? null : level }).then(
      () => {},
      (e: Error) => {
        setPicked(null)
        toast(e.message)
      },
    )
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={`${t("level.title")}: ${name}`}
      title={t("level.title")}
      className="md:max-w-110"
    >
      <div className="flex flex-col gap-2 px-3 pb-3 [--bubble:var(--field)]">
        <p dir="auto" className="m-0 px-3 text-sub wrap-anywhere text-ink-2">
          {name}
        </p>
        {offline ? <Note>{t("con.offlineTitle")}</Note> : null}
        <Choice
          label={t("level.title")}
          value={picked ?? row?.level ?? "all"}
          onPick={pick}
          options={[
            { value: "all", label: t("level.all") },
            { value: "mentions", label: t("level.mentions"), sub: t("level.mentionsSub") },
            { value: "nothing", label: t("level.nothing"), sub: t("level.nothingSub") },
          ]}
        />
      </div>
    </Sheet>
  )
}

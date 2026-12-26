// Sign out: asked once. With messages that never left this device, it shows them first: they would be gone.
import { homeRowTitle } from "@nawah/client"
import { useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { getUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth, useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Row, RowGroup, Sheet, useToast } from "../../ui/index.ts"
import { retrySend } from "../conversation/composer/send.ts"
import { ChatAvatar } from "../folders/parts.tsx"
import { Lead, useOffline } from "./pieces.tsx"

/** How long the messages get to leave before the sheet says they didn't. */
const PATIENCE = 10_000

/** Waits until nothing is on its way; true when something still is, or failed. */
const allSent = async () => {
  for (const end = Date.now() + PATIENCE; Date.now() < end; await new Promise<void>((r) => setTimeout(r, 150))) {
    const left = Object.values(getUi().pending)
    if (left.length === 0) return false
    if (left.every((p) => p.failed)) return true
  }
  return true
}

export const SignOutSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { signOut } = useAuth()
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const offline = useOffline()
  const pending = useUi((u) => u.pending)
  const unsent = Object.values(pending)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const out = () => {
    onClose()
    void signOut()
  }
  const send = async () => {
    setSending(true)
    setFailed(false)
    for (const p of unsent) if (p.failed) retrySend(session, p.clientId, toast)
    const left = await allSent()
    setSending(false)
    if (left) setFailed(true)
    else out()
  }
  const title = unsent.length ? t("out.unsent", { count: unsent.length }) : t("out.title")
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={title}
      title={title}
      className="md:max-w-110"
      foot={
        <>
          {unsent.length ? (
            <Button variant="main" wide busy={sending} disabled={offline} onClick={() => void send()}>
              {t("out.send")}
            </Button>
          ) : null}
          <Button variant="danger" wide onClick={out}>
            {t(unsent.length ? "out.drop" : "common.signOut")}
          </Button>
          <Button wide data-autofocus="" onClick={onClose}>
            {t("common.cancel")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2 px-2 pb-2">
        <Lead className="px-2">{t(unsent.length ? "out.unsentText" : "out.text")}</Lead>
        {unsent.length ? (
          <RowGroup className="bg-field">
            {unsent.map((p) => {
              const row = store.home.find((r) =>
                r.type === "group"
                  ? r.singleRoomConversationId === p.conversationId ||
                    store.groups[r.group.id]?.rooms.some((x) => x.room.conversationId === p.conversationId)
                  : r.conversation.id === p.conversationId,
              )
              return (
                <Row
                  key={p.clientId}
                  {...(row ? { lead: <ChatAvatar row={row} size={36} /> } : { icon: "chat" as const })}
                  label={<bdi>{row ? homeRowTitle(row) : t("home.chat")}</bdi>}
                  sub={<bdi className="line-clamp-2">{p.body || t("out.file")}</bdi>}
                  onClick={() => {
                    onClose()
                    void navigate(conversationHref(p.conversationId))
                  }}
                />
              )
            })}
          </RowGroup>
        ) : null}
        {failed ? (
          <p role="alert" className="m-0 px-3 text-sub wrap-anywhere text-danger">
            {t("out.failed")}
          </p>
        ) : null}
      </div>
    </Sheet>
  )
}

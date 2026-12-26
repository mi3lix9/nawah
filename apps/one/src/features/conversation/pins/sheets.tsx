import { flowPinsOf, pinChoice, sameId, shownName } from "@nawah/client"
import { useEffect, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, Confirm, Row, RowGroup, Sheet } from "../../../ui/index.ts"
import { findMessage } from "../message/find.ts"
import { usePinActions } from "./actions.ts"

const close = () => openSheet(null)

/** "Pin this message?": in a Room whether to tell its Members, in a chat whether the other person sees it too. */
export const PinSheet = ({ messageId, open }: { messageId: string; open: boolean }) => {
  const { store } = useSessionState()
  const act = usePinActions()
  const [checked, setChecked] = useState(true)
  useEffect(() => {
    if (open) setChecked(true)
  }, [open])
  const m = findMessage(store, messageId)
  if (!m) return null
  const choice = pinChoice(store, m.conversationId)
  const view = store.conversations[m.conversationId]
  const other = view?.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  const groupId = view?.conversation.groupId
  const room =
    choice === "notify" && groupId
      ? store.groups[groupId]?.rooms.find((r) => r.room.conversationId === m.conversationId)?.room
      : undefined
  const label =
    choice === "notify"
      ? t("pins.notify")
      : choice === "both" && other
        ? t("pins.alsoFor", { name: shownName(other.person) })
        : null
  return (
    <Sheet
      open={open}
      onCancel={close}
      label={t("pins.askTitle")}
      title={t("pins.askTitle")}
      className="md:max-w-100"
      foot={
        <Button
          variant="main"
          wide
          data-autofocus=""
          onClick={() => {
            close()
            void act.pin(m, choice === "both" ? checked : true, choice === "notify" && checked)
          }}
        >
          {t("pins.pin")}
        </Button>
      }
    >
      <div className="flex flex-col gap-3 px-3">
        {choice === "notify" ? (
          <p className="m-0 px-2 text-sub text-ink-2">
            {room ? t("pins.askRoom", { room: room.name }) : t("pins.askEveryone")}
          </p>
        ) : null}
        {label ? (
          <RowGroup className="bg-field">
            <Row label={label} on={checked} onToggle={setChecked} />
          </RowGroup>
        ) : null}
      </div>
    </Sheet>
  )
}

export const UnpinAllConfirm = ({
  conversationId,
  threadRootId,
  open,
}: {
  conversationId: string
  threadRootId: string | null
  open: boolean
}) => {
  const act = usePinActions()
  const { store } = useSessionState()
  return (
    <Confirm
      open={open}
      onClose={close}
      title={t("pins.unpinAllTitle")}
      text={t("pins.unpinAllBody", { count: flowPinsOf(store, conversationId, threadRootId)?.length ?? 0 })}
      action={t("pins.unpinAll")}
      onConfirm={() => void act.unpinAll(conversationId, threadRootId)}
    />
  )
}

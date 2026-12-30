// A Chat somebody starts who isn't in the other's Contacts: a request, until that one accepts it. What each of the two
// sees in the composer's place.
import { canReport, sameId, shownName } from "@nawah/client"
import type { ConversationView } from "@nawah/client"
import { useState } from "react"
import { backToChats } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Confirm, useToast } from "../../ui/index.ts"
import { openReport } from "../reports/open.ts"
import { focusComposer } from "./composer/send.ts"
import { Gate } from "./Gate.tsx"
import { useMessageActions } from "./message/actions.ts"

/** Which side of a request I am on: somebody asks me, my message waits for an answer, or I can write that one message. */
export const useRequest = (view: ConversationView | undefined) => {
  const { store } = useSessionState()
  const request = view?.conversation.request
  if (!view || !request) return null
  const me = store.me?.person.id
  const other = view.members.people.find((p) => !sameId(p.person.id, me))
  const mine = (store.messages[view.conversation.id] ?? []).filter((m) => sameId(m.authorId, me))
  const name = other ? shownName(other.person) : ""
  if (sameId(request.to, me)) return { side: "asked" as const, name, personId: request.from as string }
  // A message I took back was still the one: there is no second.
  return mine.length > 0
    ? { side: "waiting" as const, name, messageId: mine.find((m) => m.deletedAt === null)?.id ?? null }
    : { side: "new" as const, name }
}

export const RequestGate = ({
  conversationId,
  request,
}: {
  conversationId: string
  request: Exclude<NonNullable<ReturnType<typeof useRequest>>, { side: "new" }>
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const act = useMessageActions()
  const [busy, setBusy] = useState(false)
  const { name } = request
  if (request.side === "waiting") {
    const { messageId } = request
    return (
      <Gate title={t("talk.waits", { name })} text={t("talk.waitsText")}>
        {messageId === null ? null : (
          <Button onClick={() => act.remove([messageId], "everyone")}>{t("talk.takeBack")}</Button>
        )}
      </Gate>
    )
  }
  const accept = () => {
    setBusy(true)
    session
      .call("chats.acceptRequest", { conversationId: conversationId as never })
      .then(
        (conversation) => {
          session.update((s) => {
            const view = s.conversations[conversationId]
            return view
              ? { ...s, conversations: { ...s.conversations, [conversationId]: { ...view, conversation } } }
              : s
          })
          toast(t("talk.accepted"))
          focusComposer(conversationId)
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <Gate title={t("talk.asks", { name })} text={t("talk.asksText")}>
      <Button variant="main" busy={busy} onClick={accept}>
        {t("talk.accept")}
      </Button>
      <Button onClick={() => openSheet({ _tag: "DeleteRequest", conversationId, name })}>{t("talk.delete")}</Button>
      <Button
        className="text-danger"
        onClick={() => openSheet({ _tag: "ConfirmBlock", personId: request.personId, name, block: true })}
      >
        {t("blocked.block")}
      </Button>
      {canReport(store, request.personId) ? (
        <Button
          className="text-danger"
          onClick={() =>
            openReport({ kind: "person", id: request.personId }, { name, person: { id: request.personId, name } })
          }
        >
          {t("report.do")}
        </Button>
      ) : null}
    </Gate>
  )
}

/** Over the composer of a Chat I start with somebody who may not know me. */
export const OneMessageNote = ({ name }: { name: string }) => (
  <p role="note" data-glass="" className="glass mx-3 mt-0 mb-2 rounded-card px-4 py-2.5 text-sub text-ink-2">
    {t("talk.oneMessage", { name })}
  </p>
)

export const DeleteRequest = ({
  conversationId,
  name,
  open,
}: {
  conversationId: string
  name: string
  open: boolean
}) => {
  const session = useSession()
  const toast = useToast()
  return (
    <Confirm
      open={open}
      onClose={() => openSheet(null)}
      title={t("talk.requestDelete")}
      text={t("talk.requestDeleteText", { name })}
      action={t("talk.delete")}
      icon="trash"
      onConfirm={() => {
        // First: the chat goes with its request.
        backToChats()
        session
          .call("chats.deleteRequest", { conversationId: conversationId as never })
          .catch((e: Error) => toast(e.message))
      }}
    />
  )
}

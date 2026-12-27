// People I don't know who want to chat: a card over my chats, and the list behind it, where I accept, delete or block.
// Reading one here or in its chat tells them nothing.
import { homeRowPreview, homeRowTitle, rowTime } from "@nawah/client"
import { useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Confirm, Icon, Sheet, useToast } from "../../ui/index.ts"
import { ringInside } from "../../ui/press.ts"
import { RowPhoto } from "./ChatRow.tsx"
import { acceptedHere, type RequestRow, requestsOf, withoutChat } from "./requests.ts"

const Request = ({ row, now, onClose }: { row: RequestRow; now: number; onClose: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const id = row.conversation.id
  const name = homeRowTitle(row)
  const person = row.members.people[0]?.person
  const open = () => {
    onClose()
    void navigate(conversationHref(id))
  }
  const run = (work: Promise<unknown>, done: () => void) => {
    setBusy(true)
    work.then(done, (e: Error) => {
      setBusy(false)
      toast(e.message)
    })
  }
  return (
    <li className="flex flex-col gap-2 rounded-card bg-bubble p-3">
      <button
        type="button"
        className={cn("flex min-h-hit items-start gap-3 rounded-control text-start text-ink", ringInside)}
        onClick={open}
      >
        <RowPhoto row={row} now={now} size={44} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-2">
            <span dir="auto" className="min-w-0 flex-1 truncate text-name font-bold">
              {name}
            </span>
            <span className="shrink-0 text-meta text-muted">
              {rowTime(row.lastMessage?.createdAt ?? row.conversation.createdAt, now)}
            </span>
          </span>
          {person ? (
            <span dir="ltr" className="truncate text-meta text-muted rtl:text-right">
              @{person.handle}
            </span>
          ) : null}
          <span dir="auto" className="line-clamp-3 pt-1 text-body wrap-anywhere">
            {homeRowPreview(store, row).text}
          </span>
        </span>
      </button>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="main"
          busy={busy}
          className="flex-1"
          onClick={() =>
            run(session.call("chats.acceptRequest", { conversationId: id }), () => {
              session.update((s) => acceptedHere(s, id))
              toast(t("ask.accepted"))
              open()
            })
          }
        >
          {t("ask.accept")}
        </Button>
        <Button disabled={busy} className="flex-1" onClick={() => setDeleting(true)}>
          {t("ask.delete")}
        </Button>
        {person ? (
          <Button
            disabled={busy}
            className="flex-1 text-danger"
            onClick={() => {
              onClose()
              openSheet({ _tag: "ConfirmBlock", personId: person.id, name, block: true })
            }}
          >
            {t("ask.block")}
          </Button>
        ) : null}
      </div>
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t("ask.deleteTitle")}
        text={t("ask.deleteText", { name })}
        action={t("ask.delete")}
        onConfirm={() =>
          run(session.call("chats.deleteRequest", { conversationId: id }), () =>
            session.update((s) => withoutChat(s, id)),
          )
        }
      />
    </li>
  )
}

export const RequestsCard = ({ now }: { now: number }) => {
  const { store } = useSessionState()
  const [open, setOpen] = useState(false)
  const rows = requestsOf(store)
  if (rows.length === 0 && !open) return null
  const close = () => setOpen(false)
  return (
    <>
      {rows.length === 0 ? null : (
        <button
          type="button"
          aria-haspopup="dialog"
          className={cn(
            "mx-3 mb-2 flex min-h-13 w-[calc(100%-24px)] items-center gap-3 rounded-control bg-accent-soft px-3 py-2 text-start text-sub text-ink",
            ringInside,
          )}
          onClick={() => setOpen(true)}
        >
          <Icon name="userPlus" size={22} className="text-accent-text" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-bold">{t("ask.card", { count: rows.length })}</span>
            <span className="text-ink-2">{t("ask.cardText")}</span>
          </span>
          <Icon name="chevronRight" size={20} className="rtl:-scale-x-100" />
        </button>
      )}
      <Sheet open={open} onCancel={close} label={t("ask.title")} title={t("ask.title")} className="md:w-105">
        <div className="flex shrink-0 flex-col gap-3 px-3 pb-4">
          <p className="m-0 px-1 text-sub text-ink-2">{t(rows.length === 0 ? "ask.none" : "ask.text")}</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {rows.map((r) => (
              <Request key={r.conversation.id} row={r} now={now} onClose={close} />
            ))}
          </ul>
        </div>
      </Sheet>
    </>
  )
}

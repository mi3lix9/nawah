import { directory, type ForwardTarget, forwardTargets, whoOf } from "@nawah/client"
import { useEffect, useRef, useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { getUi, openSheet, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Row, RowGroup, SearchPill, Sheet, useToast } from "../../ui/index.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { stillSelectable } from "./select.tsx"
import { RoomGlyph } from "./topbar.tsx"

const Lead = ({ x }: { x: ForwardTarget }) => {
  const { store } = useSessionState()
  return x.memberId ? (
    <WhoAvatar who={whoOf(directory(store), x.memberId)} size={36} />
  ) : (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-accent-soft text-ink-2">
      <RoomGlyph icon={x.icon} kind={x.roomKind} size={20} />
    </span>
  )
}

let nth = 0

/** Where `ids` go: one or several Chats and Rooms, with or without the name of who wrote them. */
export const ForwardSheet = ({ ids, open }: { ids: ReadonlyArray<string>; open: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [query, setQuery] = useState("")
  const [to, setTo] = useState<ReadonlyArray<ForwardTarget>>([])
  const [who, setWho] = useState(true)
  const [busy, setBusy] = useState(false)
  // Pressing again after some failed sends only those, under the same ids.
  const clientIds = useRef(new Map<string, string>())
  // A Group's Rooms are targets: load the Groups that aren't here yet.
  useEffect(() => {
    if (!open) return
    setQuery("")
    setTo([])
    setWho(true)
    clientIds.current.clear()
    const s = session.getState().store
    for (const r of s.home)
      if (r.type === "group" && !s.groups[r.group.id])
        session
          .call("groups.get", { groupId: r.group.id as never })
          .then((view) => session.update((x) => ({ ...x, groups: { ...x.groups, [view.group.id]: view } })))
          .catch(() => {})
  }, [session, open])
  const targets = open ? forwardTargets(store, query) : []
  const close = () => openSheet(null)

  const send = async () => {
    // Deleted or gone since this opened: not sent.
    const messageIds = stillSelectable(session.getState().store, ids).map((m) => m.id)
    if (messageIds.length === 0) return close()
    setBusy(true)
    const failed: Array<ForwardTarget> = []
    for (const x of to) {
      const clientId = clientIds.current.get(x.conversationId) ?? `fwd-${Date.now().toString(36)}-${nth++}`
      clientIds.current.set(x.conversationId, clientId)
      await session
        .call("messages.forward", {
          messageIds: messageIds as never,
          toConversationId: x.conversationId as never,
          hideSender: !who,
          clientId,
        })
        .catch(() => void failed.push(x))
    }
    setBusy(false)
    if (failed.length > 0) {
      setTo(failed)
      return toast(t("talk.forwardFailed", { name: failed.map((x) => x.title).join(", ") }))
    }
    close()
    if (getUi().selecting) setUi({ selecting: null })
    if (to.length === 1) void navigate(conversationHref(to[0]!.conversationId))
    else toast(t("talk.sentTo", { name: t("talk.chats", { count: to.length }) }))
  }

  return (
    <Sheet
      open={open}
      onCancel={close}
      label={t("talk.forwardTo")}
      title={t("talk.forwardTo")}
      foot={
        <>
          <RowGroup className="bg-field">
            <Row icon="user" label={t("talk.showWho")} on={who} onToggle={setWho} />
          </RowGroup>
          <Button variant="main" wide disabled={to.length === 0} busy={busy} onClick={() => void send()}>
            <Icon name="forward" size={20} />
            {to.length === 0
              ? t("talk.choose")
              : t("talk.forwardGo", {
                  count: ids.length,
                  name: to.length === 1 ? to[0]!.title : t("talk.chats", { count: to.length }),
                })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-3">
        <SearchPill label={t("select.search")} value={query} onChange={setQuery} />
        {targets.length === 0 ? (
          <p role="status" className="m-0 py-6 text-center text-sub text-muted">
            {t("select.none")}
          </p>
        ) : (
          <RowGroup label={t("talk.forwardTo")} className="mb-3 bg-field">
            {targets.map((x) => (
              <Row
                key={x.conversationId}
                lead={<Lead x={x} />}
                label={<bdi>{x.title}</bdi>}
                sub={x.sub}
                check={to.some((c) => c.conversationId === x.conversationId)}
                onToggle={(on) =>
                  setTo(on ? [...to, x] : to.filter((c) => c.conversationId !== x.conversationId))
                }
              />
            ))}
          </RowGroup>
        )}
      </div>
    </Sheet>
  )
}

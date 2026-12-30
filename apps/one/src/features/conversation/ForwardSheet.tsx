import { directory, type ForwardTarget, forwardTargets, whoOf } from "@nawah/client"
import { useEffect, useRef, useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { getUi, openSheet, setUi } from "../../app/ui.ts"
import { namesOf, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Row, RowGroup, SearchPill, Sheet, useToast } from "../../ui/index.ts"
import { askRefused, holds } from "../consent/ask.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { makeForward } from "./forward.ts"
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

/** Where `ids` go: one or several Chats and Rooms, with or without the name of who wrote them. */
export const ForwardSheet = ({ ids, open }: { ids: ReadonlyArray<string>; open: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [query, setQuery] = useState("")
  const [to, setTo] = useState<ReadonlyArray<ForwardTarget>>([])
  const [who, setWho] = useState(true)
  const [busy, setBusy] = useState(false)
  const forward = useRef<ReturnType<typeof makeForward> | null>(null)
  // A Group's Rooms are targets: load the Groups that aren't here yet.
  useEffect(() => {
    if (!open) return
    setQuery("")
    setTo([])
    setWho(true)
    setBusy(false)
    forward.current = null
    const s = session.getState().store
    for (const r of s.home)
      if (r.type === "group" && !s.groups[r.group.id])
        session
          .call("groups.get", { groupId: r.group.id as never })
          .then((view) => session.update((x) => ({ ...x, groups: { ...x.groups, [view.group.id]: view } })))
          .catch(() => {})
  }, [session, open, ids])
  const targets = open ? forwardTargets(store, query) : []
  const close = () => openSheet(null)

  const send = async (to: ReadonlyArray<ForwardTarget>): Promise<void> => {
    const mine = (forward.current ??= makeForward(session, ids))
    if (mine.empty) return close()
    // Before any of them goes. A copy mentions nobody, so only a Bot's own chat asks; after Allow the next one does.
    if (to.some((x) => holds(session, x.conversationId, [], () => void send(to)))) return
    const { sheet, selecting } = getUi()
    setBusy(true)
    const failed: Array<ForwardTarget> = []
    let refused: ForwardTarget | undefined
    for (const x of to)
      await mine.to(x.conversationId, !who).catch((e: { readonly code?: string }) => {
        failed.push(x)
        if (e.code === "bot-consent") refused ??= x
      })
    // Closed meanwhile, or open again for others: what is on screen now stays as it is.
    const here = getUi().sheet === sheet
    if (forward.current === mine) setBusy(false)
    if (failed.length > 0) {
      if (here) setTo(failed)
      const say = () => void toast(t("talk.forwardFailed", { name: namesOf(failed.map((x) => x.title)) }))
      if (!here || !refused) return say()
      return askRefused(session, refused.conversationId, "", () => void send(failed)).catch(say)
    }
    if (here) close()
    if (selecting !== null && getUi().selecting === selecting) setUi({ selecting: null })
    if (here && to.length === 1) void navigate(conversationHref(to[0]!.conversationId))
    else toast(t("talk.sentTo", { name: to.length === 1 ? to[0]!.title : t("talk.chats", { count: to.length }) }))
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
          <Button variant="main" wide disabled={to.length === 0} busy={busy} onClick={() => void send(to)}>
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
                onToggle={(on) => setTo(on ? [...to, x] : to.filter((c) => c.conversationId !== x.conversationId))}
              />
            ))}
          </RowGroup>
        )}
      </div>
    </Sheet>
  )
}

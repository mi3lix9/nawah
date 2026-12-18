// Port of apps/web/src/features/conversation/select.ts: select messages, Telegram-style (SPEC decision 13): what's
// picked, the selection bar, Delete's confirm and the Forward picker (sheet bodies; SheetHost frames them).
import {
  canDeleteAll,
  copyText,
  directory,
  forwardTargets,
  oldestFirst,
  selectable,
  type Store,
  timeLabel,
  whoOf,
} from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { One } from "one"
import { type ReactNode, useEffect, useState } from "react"
import { getUi, openSheet, setUi, type Ui, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, IconButton, useToast } from "../../ui/index.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { navigate, conversationHref } from "../../app/nav.ts"
import { RoomGlyph } from "./topbar.tsx"

/** A loaded message by id, in a conversation's main flow or an open thread. */
export const findMessage = (store: Store, messageId: string): ChatMessage | undefined => {
  for (const list of [...Object.values(store.messages), ...Object.values(store.threads)]) {
    const m = list.find((x) => x.id === messageId)
    if (m) return m
  }
  return undefined
}

/** `ids` that are loaded and still selectable (not deleted or streaming since), oldest first. */
export const stillSelectable = (store: Store, ids: ReadonlyArray<string>): Array<ChatMessage> =>
  oldestFirst(ids.map((id) => findMessage(store, id)).filter((m): m is ChatMessage => m !== undefined && selectable(m)))

/**
 * The selection, only while `where` (the pane's conversation or thread root) is where it began and something in it
 * can still be picked; else null. The one way to read `ui.selecting`.
 */
export const activeSelection = (store: Store, selecting: Ui["selecting"], where: string | null): Ui["selecting"] => {
  if (!selecting || selecting.where !== where) return null
  const live = new Set<string>(stillSelectable(store, selecting.ids).map((m) => m.id))
  const ids = selecting.ids.filter((id) => live.has(id))
  return ids.length > 0 ? { ...selecting, ids } : null
}

/** The picked messages in this pane, oldest first; null when not selecting here. */
export const useSelected = (pane: "main" | "thread", where: string | null): Array<ChatMessage> | null => {
  const { store } = useSessionState()
  const selecting = useUi((u) => u.selecting)
  const s = activeSelection(store, selecting, where)
  return s && s.pane === pane ? stillSelectable(store, s.ids) : null
}

const Action = (o: { label: string; icon: ReactNode; onClick: () => void; danger?: boolean }) => (
  <button
    type="button"
    aria-label={o.label}
    className={cn(
      "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors hover:bg-[var(--hover)]",
      o.danger ? "text-[var(--danger)]" : "text-[var(--ink)]",
    )}
    onClick={o.onClick}
  >
    {o.icon}
    <span className="max-md:hidden">{o.label}</span>
  </button>
)

/** The pane's header while selecting: ✕, "N selected", then Copy, Forward and Delete (only when I may). */
export const SelectBar = ({ list, glass }: { list: ReadonlyArray<ChatMessage>; glass: boolean }) => {
  const { store } = useSessionState()
  const toast = useToast()
  const count = (
    <h2 aria-live="polite" data-select-count="" className="min-w-0 flex-1 truncate text-[17px] font-semibold">
      {t("select.count", { count: list.length })}
    </h2>
  )
  const cancel = <IconButton label={t("select.cancel")} icon="close" onClick={() => setUi({ selecting: null })} />
  const copy = () => {
    const dir = directory(store)
    const text = copyText(list, (id) => whoOf(dir, id).name, timeLabel)
    setUi({ selecting: null })
    One.Clipboard.setString(text).then(
      () => toast(t("common.copied")),
      () => toast(t("copyFailed")),
    )
  }
  const actions = (
    <>
      <Action label={t("select.copy")} icon={<Icon name="copy" size={18} />} onClick={copy} />
      <Action
        label={t("select.forward")}
        icon={<Icon name="send" size={18} />}
        onClick={() => openSheet({ _tag: "Forward", ids: list.map((m) => m.id) })}
      />
      {canDeleteAll(store, list) ? (
        <Action
          label={t("select.delete")}
          icon={<Icon name="trash" size={18} />}
          danger
          onClick={() => openSheet({ _tag: "DeleteMessages", ids: list.map((m) => m.id) })}
        />
      ) : null}
    </>
  )
  return glass ? (
    <header data-topbar="" data-select-bar="" className="glass-top relative flex items-center gap-2">
      <div className="glass-pill flex shrink-0 items-center px-1.5">{cancel}</div>
      <div className="glass-pill flex min-w-0 flex-1 items-center gap-1 ps-4 pe-1.5">
        {count}
        {actions}
      </div>
    </header>
  ) : (
    <header data-select-bar="" className="flex items-center gap-1 border-b border-[var(--rule)] px-2 py-2">
      {cancel}
      {count}
      {actions}
    </header>
  )
}

/** The round check at a row's start while selecting (Telegram). For MessageRow. */
export const CheckCircle = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    data-check={on ? "on" : "off"}
    className={cn(
      "absolute start-3 top-1/2 flex h-[22px] w-[22px] -translate-y-1/2 items-center justify-center rounded-full border-2 transition-colors duration-150",
      on
        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
        : "border-[var(--rule-strong)] bg-[var(--bg)]",
    )}
  >
    {on ? <Icon name="check" size={14} /> : null}
  </span>
)

/** Sheet `DeleteMessages`'s body (title: `select.deleteTitle`). */
export const DeleteMessagesConfirm = ({ ids }: { ids: ReadonlyArray<string> }) => {
  const session = useSession()
  const toast = useToast()
  const confirm = () => {
    openSheet(null)
    // The selection stays until the call works, so a failure can be retried.
    Promise.all(ids.map((id) => session.call("messages.delete", { messageId: id as never }))).then(
      () => setUi({ selecting: null }),
      (e: Error) => toast(e.message),
    )
  }
  return (
    <div className="flex flex-col gap-4 p-5">
      <p className="text-sm text-[var(--ink-2)]">{t("select.deleteBody")}</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => openSheet(null)}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" onClick={confirm}>
          <Icon name="trash" size={16} />
          {t("select.delete")}
        </Button>
      </div>
    </div>
  )
}

const SenderChoice = (o: { on: boolean; label: string; onClick: () => void }) => (
  <button
    type="button"
    role="radio"
    aria-checked={o.on}
    className={cn(
      "h-8 rounded-md px-2 text-sm font-medium transition-colors",
      o.on ? "bg-[var(--bg)] text-[var(--ink)] shadow-sm" : "text-[var(--muted)] hover:text-[var(--ink)]",
    )}
    onClick={o.onClick}
  >
    {o.label}
  </button>
)

let forwardClient = 0

/** Sheet `Forward`'s body (title: `select.forwardTo`): Show or Hide sender names, a search, and my Chats and Rooms;
 *  a pick sends and opens it. */
export const ForwardPicker = ({ ids }: { ids: ReadonlyArray<string> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [query, setQuery] = useState("")
  const [hideSender, setHideSender] = useState(false)
  // A Group's rooms are targets: load the Groups the store doesn't have yet.
  useEffect(() => {
    const s = session.getState().store
    for (const r of s.home)
      if (r.type === "group" && !s.groups[r.group.id])
        session
          .call("groups.get", { groupId: r.group.id as never })
          .then((view) => session.update((x) => ({ ...x, groups: { ...x.groups, [view.group.id]: view } })))
          .catch(() => {})
  }, [session])
  const targets = forwardTargets(store, query)
  const dir = directory(store)
  const pick = (toConversationId: string) => {
    // Deleted or gone since the picker opened: not sent.
    const messageIds = stillSelectable(session.getState().store, ids).map((m) => m.id)
    openSheet(null)
    if (messageIds.length === 0) return
    const clientId = `fwd-${session.accountId}-${Date.now().toString(36)}-${forwardClient++}`
    session
      .call("messages.forward", {
        messageIds: messageIds as never,
        toConversationId: toConversationId as never,
        hideSender,
        clientId,
      })
      .then(
        () => {
          // The selection ends when Forward works and opens the target.
          if (getUi().selecting) setUi({ selecting: null })
          void navigate(conversationHref(toConversationId))
        },
        (e: Error) => toast(e.message),
      )
  }
  return (
    <div className="flex min-h-0 flex-col gap-3 p-5 pt-2">
      <div
        role="radiogroup"
        aria-label={t("select.senderNames")}
        className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-2)] p-1"
      >
        <SenderChoice on={!hideSender} label={t("select.showNames")} onClick={() => setHideSender(false)} />
        <SenderChoice on={hideSender} label={t("select.hideNames")} onClick={() => setHideSender(true)} />
      </div>
      <input
        type="search"
        aria-label={t("select.search")}
        placeholder={t("select.search")}
        dir="auto"
        className="h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      {targets.length === 0 ? (
        <p role="status" className="py-6 text-center text-sm text-[var(--muted)]">
          {t("select.none")}
        </p>
      ) : (
        <ul
          aria-label={t("select.forwardTo")}
          data-forward-targets=""
          className="-mx-2 max-h-[min(50vh,420px)] overflow-y-auto"
        >
          {targets.map((x) => (
            <li key={x.conversationId}>
              <button
                type="button"
                data-forward-to={x.conversationId}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-[var(--hover)]"
                onClick={() => pick(x.conversationId)}
              >
                {x.memberId ? (
                  <WhoAvatar who={whoOf(dir, x.memberId)} size={40} />
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--muted)]">
                    <RoomGlyph icon={x.icon} size={20} />
                  </span>
                )}
                <span className="flex min-w-0 flex-col">
                  <span dir="auto" className="truncate text-[15px] font-medium">
                    {x.title}
                  </span>
                  {x.sub ? (
                    <span dir="auto" className="truncate text-xs text-[var(--muted)]">
                      {x.sub}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

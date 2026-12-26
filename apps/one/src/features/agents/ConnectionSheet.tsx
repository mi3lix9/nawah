// Add or edit a Connection: a name, the room it lands in, the kind's own field (Telegram token, email From
// address), on/off, its address once saved (inbound URL, the bot's @handle, the web chat embed snippet).
import { removeConnection, upsertConnection } from "@nawah/client"
import type { Connection, ConnectionDraft } from "@nawah/contracts"
import { useState } from "react"
import { openSheet, type Sheet as SheetT } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Confirm, Field, Icon, Row, RowGroup, Select, SkeletonRows, useToast } from "../../ui/index.ts"
import { loadConnections, saveConnection, useLoad } from "./data.ts"
import { connectionIcon } from "./parts.tsx"
import { SecretLink } from "./SecretLink.tsx"

export const embedSnippet = (src: string) => `<script src="${src}" async></script>`

type EditSheet = Extract<SheetT, { _tag: "EditConnection" }>

/**
 * The form seeds its fields from the saved Connection once, so it opens only after `connections.list` has it: opened
 * before the list loaded, it would start from the defaults and a save would overwrite the Connection with them.
 */
export const EditConnectionSheet = ({ s }: { s: EditSheet }) => {
  const { store } = useSessionState()
  useLoad(s.connectionId ? s.groupId : null, loadConnections)
  if (s.connectionId === null) return <ConnectionForm key="new" s={s} saved={undefined} />
  const list = store.connections[s.groupId]
  if (list === undefined) return <SkeletonRows rows={4} />
  const saved = list.find((c) => c.id === s.connectionId)
  if (!saved) return <p className="p-5 text-sub text-muted">{t("ag.connNotFound")}</p>
  return <ConnectionForm key={saved.id} s={s} saved={saved} />
}

/** Back to where it was opened from: the Bot's settings, or its Group's. */
export const leaveConnection = (s: EditSheet) =>
  openSheet(
    s.fromBot
      ? { _tag: "BotSettings", botId: s.fromBot, tab: "connections" }
      : { _tag: "GroupSettings", groupId: s.groupId, tab: "connections" },
  )

const ConnectionAddress = ({ connection }: { connection: Connection }) => {
  const session = useSession()
  const toast = useToast()
  const { kind, address } = connection
  if (!address) return null
  const renew = () =>
    session.call("connections.rotateKey", { id: connection.id }).then(
      (c: Connection) => {
        session.update((st) => upsertConnection(st, c))
        toast(t("ag.addr.rotated"))
      },
      (e: Error) => toast(e.message),
    )
  const keyed = kind === "webhook" || kind === "email"
  return (
    <SecretLink
      text={kind === "web-chat" ? embedSnippet(address) : address}
      label={t(`ag.addr.${kind}`)}
      hint={`${t(`ag.addr.${kind}Hint`)}${keyed ? ` ${t("ag.addr.secret")}` : ""}`}
      {...(keyed ? { renew } : {})}
    />
  )
}

const ConnectionForm = ({ s, saved }: { s: EditSheet; saved: Connection | undefined }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const view = store.groups[s.groupId]
  const kind = saved?.kind ?? s.kind
  const rooms = view?.rooms.map((r) => r.room) ?? []
  const [name, setName] = useState(saved?.name ?? t(`ag.conn.${kind}`))
  const [roomId, setRoomId] = useState<string>(saved?.roomId ?? rooms[0]?.id ?? "")
  const [enabled, setEnabled] = useState(saved?.enabled ?? true)
  const [token, setToken] = useState("")
  const [from, setFrom] = useState(saved?.fromAddress ?? "")
  const [busy, setBusy] = useState(false)
  const back = () => leaveConnection(s)
  const [removing, setRemoving] = useState(false)
  /** What Telegram or the server said about it: beside the field, not in passing. */
  const [problem, setProblem] = useState<string | null>(null)
  const valid =
    name.trim() !== "" && roomId !== "" && (kind !== "telegram" || saved !== undefined || token.trim() !== "")
  const save = () => {
    if (!valid || busy) return
    const draft: ConnectionDraft = {
      kind,
      name: name.trim(),
      roomId: roomId as never,
      enabled,
      ...(token.trim() ? { secret: token.trim() } : {}),
      ...(kind === "email" && from.trim() ? { fromAddress: from.trim() } : {}),
    }
    setBusy(true)
    setProblem(null)
    saveConnection(session, s.groupId, s.connectionId, draft).then(
      (c) => {
        setBusy(false)
        // A new one stays open to show its address.
        if (s.connectionId) back()
        else openSheet({ ...s, connectionId: c.id })
      },
      (e: Error) => {
        setBusy(false)
        setProblem(e.message)
      },
    )
  }
  const remove = () =>
    saved &&
    session.call("connections.delete", { id: saved.id }).then(
      () => {
        session.update((st) => removeConnection(st, saved.id, s.groupId))
        back()
      },
      (e: Error) => toast(e.message),
    )
  return (
    <form
      aria-label={t("ag.connection")}
      className="flex flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="flex flex-col gap-4 p-5 max-md:p-4">
        <p className="m-0 flex items-start gap-3 text-sub text-muted">
          <Icon name={connectionIcon(kind)} size={22} className="text-ink-2" />
          {t(`ag.conn.${kind}Hint`)}
        </p>
        {kind === "telegram" && !saved ? (
          <ol className="m-0 flex list-decimal flex-col gap-2 ps-5 text-sub">
            <li>
              <b className="font-semibold">{t("conn.tg1")}</b>
              <span className="block text-meta text-muted">{t("conn.tg1Hint")}</span>
            </li>
            <li>
              <b className="font-semibold">{t("conn.tg2")}</b>
              <span className="block text-meta text-muted">{t("conn.tg2Hint")}</span>
            </li>
            <li>
              <b className="font-semibold">{t("conn.tg3")}</b>
            </li>
          </ol>
        ) : null}
        {kind === "telegram" ? (
          <Field
            label={t("ag.token")}
            type="password"
            autoComplete="off"
            value={token}
            placeholder={saved ? t("ag.tokenKeep") : "123456:ABC-DEF…"}
            onChange={(v) => {
              setToken(v)
              setProblem(null)
            }}
            hint={t("ag.tokenHint")}
            error={problem}
          />
        ) : null}
        <Field label={t("ag.name")} maxLength={60} value={name} onChange={setName} />
        <Select
          label={t("ag.landsIn")}
          value={roomId}
          options={rooms.map((r) => ({ value: r.id, label: r.name }))}
          onPick={setRoomId}
        />
        {kind === "email" ? (
          <Field label={t("ag.from")} type="email" value={from} placeholder="support@example.com" onChange={setFrom} />
        ) : null}
        {saved ? (
          <RowGroup className="bg-surface-2">
            <Row label={t("ag.on")} on={enabled} onToggle={setEnabled} />
          </RowGroup>
        ) : (
          <p className="m-0 rounded-control border border-rule px-4 py-3 text-sub">{t(`conn.get.${kind}`)}</p>
        )}
        {saved?.lastError ? (
          <p role="alert" className="m-0 flex items-start gap-2 text-sub text-danger">
            <Icon name="info" size={18} />
            {saved.lastError}
          </p>
        ) : null}
        {problem && kind !== "telegram" ? (
          <p role="alert" className="m-0 text-sub font-semibold text-danger">
            {problem}
          </p>
        ) : null}
        {saved ? <ConnectionAddress connection={saved} /> : null}
        {saved ? (
          <Button className="self-start text-danger" onClick={() => setRemoving(true)}>
            <Icon name="trash" size={18} />
            {t("ag.removeConn")}
          </Button>
        ) : null}
        <Confirm
          open={removing}
          onClose={() => setRemoving(false)}
          title={t("conn.removeAsk", { name: iso(saved?.name ?? "") })}
          text={t("conn.removeSure")}
          action={t("ag.removeConn")}
          onConfirm={() => void remove()}
        />
      </div>
      <footer className="sticky bottom-0 z-10 flex justify-end gap-2 border-t border-rule bg-bg px-4 py-3 max-md:pb-[max(var(--space-3),env(safe-area-inset-bottom))]">
        <Button variant="main" type="submit" className="min-w-45 max-md:flex-1" busy={busy} disabled={!valid || busy}>
          {t(saved ? "common.save" : "conn.connect")}
        </Button>
      </footer>
    </form>
  )
}

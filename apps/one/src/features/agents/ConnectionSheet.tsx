// Add or edit a Connection: a name, the room it lands in, the kind's own field (Telegram token, email From
// address), on/off, its address once saved (inbound URL, the bot's @handle, the web chat embed snippet).
import { removeConnection, upsertConnection } from "@nawah/client"
import type { Connection, ConnectionDraft } from "@nawah/contracts"
import { useState } from "react"
import { openSheet, type Sheet as SheetT } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Input, Select, Switch, useToast } from "../../ui/index.ts"
import { CommandBox } from "../group/sheets.tsx"
import { Block, SwitchLine } from "../statusRules/fields.tsx"
import { connectionEmoji } from "./ConnectionsTab.tsx"
import { loadConnections, saveConnection, useLoad } from "./data.ts"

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
  if (list === undefined) return <p className="p-5 text-sm text-[var(--muted)]">{t("common.loading")}</p>
  const saved = list.find((c) => c.id === s.connectionId)
  if (!saved) return <p className="p-5 text-sm text-[var(--muted)]">{t("ag.connNotFound")}</p>
  return <ConnectionForm key={saved.id} s={s} saved={saved} />
}

/** The inbound address, hidden until asked for (it is a secret), with Copy and, for keyed URLs, a new one. */
const ConnectionAddress = ({ connection }: { connection: Connection }) => {
  const session = useSession()
  const toast = useToast()
  const [shown, setShown] = useState(false)
  const kind = connection.kind
  const keyed = kind === "webhook" || kind === "email"
  if (!connection.address) return null
  return (
    <Block title={t(`ag.addr.${kind}`)}>
      {shown ? (
        <CommandBox
          text={kind === "web-chat" ? embedSnippet(connection.address) : connection.address}
          label={t(`ag.addr.${kind}`)}
        />
      ) : (
        <Button variant="secondary" className="mt-3 h-8 self-start px-3 text-xs" onClick={() => setShown(true)}>
          <Icon name="eye" size={14} />
          {t("ag.addr.show")}
        </Button>
      )}
      <p className="text-xs text-[var(--muted)]">{t(`ag.addr.${kind}Hint`)}</p>
      {keyed ? (
        <>
          <p className="text-xs text-[var(--muted)]">{t("ag.addr.secret")}</p>
          <Button
            variant="secondary"
            className="h-8 self-start px-3 text-xs"
            onClick={() =>
              session.call("connections.rotateKey", { id: connection.id }).then(
                (c: Connection) => {
                  session.update((st) => upsertConnection(st, c))
                  toast(t("ag.addr.rotated"))
                },
                (e: Error) => toast(e.message),
              )
            }
          >
            {t("ag.rotate")}
          </Button>
        </>
      ) : null}
    </Block>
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
  const back = () => openSheet({ _tag: "GroupSettings", groupId: s.groupId, tab: "connections" })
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
    saveConnection(session, s.groupId, s.connectionId, draft).then(
      (c) => {
        setBusy(false)
        // A new one stays open to show its address.
        if (s.connectionId) back()
        else openSheet({ ...s, connectionId: c.id })
      },
      (e: Error) => {
        setBusy(false)
        toast(e.message)
      },
    )
  }
  return (
    <form
      aria-label={t("ag.connection")}
      className="flex flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="flex flex-col gap-5 p-5">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-2)] text-xl"
          >
            {connectionEmoji(kind)}
          </span>
          <p className="min-w-0 flex-1 text-xs text-[var(--muted)]">{t(`ag.conn.${kind}Hint`)}</p>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("ag.name")}
          <Input dir="auto" maxLength={60} value={name} onChange={(e) => setName(e.currentTarget.value)} />
        </label>
        <Select
          label={t("ag.landsIn")}
          value={roomId}
          options={rooms.map((r) => ({ value: r.id, label: `#${r.name}` }))}
          onPick={setRoomId}
        />
        {kind === "telegram" ? (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("ag.token")}
            <Input
              dir="ltr"
              type="password"
              autoComplete="off"
              value={token}
              placeholder={saved ? t("ag.tokenKeep") : "123456:ABC-DEF…"}
              onChange={(e) => setToken(e.currentTarget.value)}
            />
            <span className="text-xs font-normal text-[var(--muted)]">{t("ag.tokenHint")}</span>
          </label>
        ) : null}
        {kind === "email" ? (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("ag.from")}
            <Input
              dir="ltr"
              type="email"
              value={from}
              placeholder="support@example.com"
              onChange={(e) => setFrom(e.currentTarget.value)}
            />
          </label>
        ) : null}
        <SwitchLine
          label={t("ag.on")}
          control={<Switch label={t("ag.on")} checked={enabled} onCheckedChange={setEnabled} />}
        />
        {saved?.lastError ? (
          <p className="flex items-start gap-1.5 rounded-lg bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-3 py-2 text-xs text-[var(--danger)]">
            <Icon name="info" size={14} />
            {saved.lastError}
          </p>
        ) : null}
        {saved ? <ConnectionAddress connection={saved} /> : null}
        {saved ? (
          <div className="border-t border-[var(--rule)] pt-4">
            <Button
              variant="danger"
              onClick={() =>
                session.call("connections.delete", { id: saved.id }).then(
                  () => {
                    session.update((st) => removeConnection(st, saved.id, s.groupId))
                    back()
                  },
                  (e: Error) => toast(e.message),
                )
              }
            >
              <Icon name="trash" size={15} />
              {t("ag.removeConn")}
            </Button>
          </div>
        ) : null}
      </div>
      <footer className="sticky bottom-0 z-10 flex justify-end gap-2 border-t border-[var(--rule)] bg-[var(--bg)] px-5 py-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))]">
        <Button variant="secondary" onClick={back}>
          {saved ? t("common.close") : t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={!valid || busy}>
          {t("common.save")}
        </Button>
      </footer>
    </form>
  )
}

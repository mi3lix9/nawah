// Group settings → Connections (specs/bot-platform §6): outside services plugged into the Group's rooms. Members
// see the list; admins (ManageGroup) add, edit, turn off and remove them.
import { can, type GroupView } from "@nawah/client"
import type { Connection, ConnectionKind } from "@nawah/contracts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Switch, useToast } from "../../ui/index.ts"
import { loadConnections, saveConnection, useLoad } from "./data.ts"
import { Empty, rowClass, SectionTitle } from "./parts.tsx"

export const CONNECTION_KINDS: ReadonlyArray<ConnectionKind> = ["email", "web-chat", "telegram", "webhook"]
export const connectionEmoji = (k: ConnectionKind) =>
  ({ email: "✉️", "web-chat": "💬", telegram: "✈️", webhook: "🔗" })[k]

const roomOf = (view: GroupView, roomId: string) => view.rooms.find((r) => r.room.id === roomId)?.room.name ?? "?"

export const ConnectionsTab = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id as string
  useLoad(groupId, loadConnections)
  const admin = can(view.myPermissions, "ManageGroup")
  const list = store.connections[groupId]
  const toggle = (c: Connection, enabled: boolean) =>
    saveConnection(session, groupId, c.id, {
      kind: c.kind,
      name: c.name,
      roomId: c.roomId,
      enabled,
      ...(c.fromAddress ? { fromAddress: c.fromAddress } : {}),
    }).catch((e: Error) => toast(e.message))
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs">
        <SectionTitle title={t("ag.connections")} hint={t("ag.connectionsHint")} />
        {list === undefined ? (
          <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p>
        ) : list.length === 0 ? (
          <Empty icon="link" text={t("ag.noConnectionsYet")} />
        ) : (
          <ul className={rowClass}>
            {list.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                <button
                  type="button"
                  disabled={!admin}
                  className="flex min-w-0 flex-1 items-center gap-3 text-start"
                  onClick={() => openSheet({ _tag: "EditConnection", groupId, connectionId: c.id, kind: c.kind })}
                >
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)]"
                  >
                    {connectionEmoji(c.kind)}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span dir="auto" className="truncate text-sm font-medium">
                      {c.name}
                    </span>
                    <span className="truncate text-xs text-[var(--muted)]">
                      {/* The address is a secret: only the Connection's sheet shows it, behind Show address. */}
                      {`${t(`ag.conn.${c.kind}`)} → #${roomOf(view, c.roomId)}`}
                    </span>
                    {c.lastError ? (
                      <span className="flex items-center gap-1 text-xs text-[var(--danger)]">
                        <Icon name="info" size={12} />
                        {c.lastError}
                      </span>
                    ) : null}
                  </span>
                </button>
                {admin ? (
                  <Switch
                    label={t("ag.enabled", { name: c.name })}
                    checked={c.enabled}
                    onCheckedChange={(on) => toggle(c, on)}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {admin ? (
          <div className="flex flex-wrap gap-2">
            {CONNECTION_KINDS.map((k) => (
              <Button
                key={k}
                variant="secondary"
                className="h-8 px-3 text-xs"
                onClick={() => openSheet({ _tag: "EditConnection", groupId, connectionId: null, kind: k })}
              >
                <span aria-hidden="true">{connectionEmoji(k)}</span>
                {t("ag.addConn", { kind: t(`ag.conn.${k}`) })}
              </Button>
            ))}
          </div>
        ) : null}
      </section>
      <p className="px-1 text-xs text-[var(--muted)]">{t("ag.outsideHint")}</p>
    </div>
  )
}

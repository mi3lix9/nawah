// Group settings → Connections (specs/bot-platform §6): outside services plugged into the Group's rooms. Members
// see the list; admins (ManageGroup) add, edit, turn off and remove them.
import { can, type GroupView } from "@nawah/client"
import type { Connection, ConnectionKind } from "@nawah/contracts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Icon, useToast } from "../../ui/index.ts"
import { loadConnections, saveConnection, useLoad } from "./data.ts"
import { Heading, Hint, LinkRow, List, NoRows, rowClass, RowSwitch, Words } from "../bot/settings/parts.tsx"
import { connectionIcon } from "./parts.tsx"

export const CONNECTION_KINDS: ReadonlyArray<ConnectionKind> = ["email", "web-chat", "telegram", "webhook"]

const roomOf = (view: GroupView, roomId: string) => view.rooms.find((r) => r.room.id === roomId)?.room.name ?? "?"

export const ConnectionsTab = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id as string
  const load = useLoad(groupId, loadConnections)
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
  const open = (connectionId: string | null, kind: ConnectionKind) =>
    openSheet({ _tag: "EditConnection", groupId, connectionId, kind })
  return (
    <section aria-label={t("ag.connections")}>
      <Heading hint={t("ag.connectionsHint")}>{t("ag.connections")}</Heading>
      {list === undefined || list.length === 0 ? (
        <NoRows load={list === undefined ? load : null} empty={t("ag.noConnectionsYet")} />
      ) : (
        <List label={t("ag.connections")}>
          {list.map((c) => {
            // The address is a secret: only the Connection's own page shows it, when asked.
            const about = (
              <>
                {`${t(`ag.conn.${c.kind}`)} · ${t("bs.connectionLands", { room: iso(roomOf(view, c.roomId)) })}`}
                {c.lastError ? <span className="block text-danger">{c.lastError}</span> : null}
              </>
            )
            return (
              <li key={c.id} className="flex items-center">
                {admin ? (
                  <>
                    <LinkRow
                      auto
                      icon={connectionIcon(c.kind)}
                      title={c.name}
                      sub={about}
                      onClick={() => open(c.id, c.kind)}
                    />
                    <RowSwitch label={t("ag.enabled", { name: c.name })} on={c.enabled} set={(on) => toggle(c, on)} />
                  </>
                ) : (
                  <div className={rowClass}>
                    <Icon name={connectionIcon(c.kind)} size={22} className="text-ink-2" />
                    <Words auto title={c.name} sub={about} />
                  </div>
                )}
              </li>
            )
          })}
        </List>
      )}
      {admin ? (
        <>
          <Heading>{t("bs.connectionAdd")}</Heading>
          <List label={t("bs.connectionAdd")}>
            {CONNECTION_KINDS.map((k) => (
              <li key={k}>
                <LinkRow
                  icon={connectionIcon(k)}
                  title={t(`ag.conn.${k}`)}
                  sub={t(`ag.conn.${k}Hint`)}
                  onClick={() => open(null, k)}
                />
              </li>
            ))}
          </List>
        </>
      ) : null}
      <Hint>{t("ag.outsideHint")}</Hint>
    </section>
  )
}

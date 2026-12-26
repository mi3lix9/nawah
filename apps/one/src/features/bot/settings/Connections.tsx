// Bot settings › Connections: how people outside reach the Rooms this Bot answers in. They belong to a Group, so only its
// admins add and change them; everyone else sees what is there.
import { can } from "@nawah/client"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Icon } from "../../../ui/index.ts"
import { CONNECTION_KINDS } from "../../agents/ConnectionsTab.tsx"
import { connectionIcon, useBotPlaces } from "../../agents/parts.tsx"
import { Heading, LinkRow, List, Note, Page, PageHead, type PageProps, rowClass, Words } from "./parts.tsx"

export const Connections = ({ bot, titleRef }: PageProps) => {
  const { store } = useSessionState()
  const { groups } = useBotPlaces(bot.id)
  return (
    <Page>
      <PageHead
        titleRef={titleRef}
        title={t("bs.connections")}
        lead={t("bs.connectionsLead", { name: iso(bot.displayName) })}
      />
      {groups.length === 0 ? (
        <Note tone="info" icon="link">
          {t("bs.connectionsNoGroup")}
        </Note>
      ) : null}
      {groups.map((g) => {
        const view = store.groups[g.id]
        const list = store.connections[g.id] ?? []
        const admin = view !== undefined && can(view.myPermissions, "ManageGroup")
        const open = (connectionId: string | null, kind: (typeof CONNECTION_KINDS)[number]) =>
          openSheet({ _tag: "EditConnection", groupId: g.id, connectionId, kind, fromBot: bot.id })
        return (
          <section key={g.id} aria-label={g.name}>
            <Heading hint={admin ? undefined : t("bs.connectionsAdmins")}>
              <span dir="auto">{g.name}</span>
            </Heading>
            {list.length > 0 ? (
              <div className="mb-3">
                <List label={t("ag.connections")}>
                  {list.map((c) => {
                    const room = view?.rooms.find((r) => r.room.id === c.roomId)?.room.name ?? "?"
                    const about = (
                      <>
                        {t("bs.connectionLands", { room: iso(room) })} · {t(c.enabled ? "bs.on" : "bs.off")}
                        {c.lastError ? <span className="block text-danger">{c.lastError}</span> : null}
                      </>
                    )
                    return (
                      <li key={c.id}>
                        {admin ? (
                          <LinkRow
                            icon={connectionIcon(c.kind)}
                            title={c.name}
                            sub={about}
                            auto
                            onClick={() => open(c.id, c.kind)}
                          />
                        ) : (
                          <div className={rowClass}>
                            <Icon name={connectionIcon(c.kind)} size={22} className="text-ink-2" />
                            <Words title={c.name} sub={about} auto />
                          </div>
                        )}
                      </li>
                    )
                  })}
                </List>
              </div>
            ) : null}
            {admin ? (
              <List label={t("bs.connectionAdd")}>
                {CONNECTION_KINDS.map((kind) => (
                  <li key={kind}>
                    <LinkRow
                      icon={connectionIcon(kind)}
                      title={t("ag.addConn", { kind: t(`ag.conn.${kind}`) })}
                      sub={t(`ag.conn.${kind}Hint`)}
                      onClick={() => open(null, kind)}
                    />
                  </li>
                ))}
              </List>
            ) : list.length === 0 ? (
              <p className="m-0 px-1 text-sub text-muted">{t("ag.noConnectionsYet")}</p>
            ) : null}
          </section>
        )
      })}
    </Page>
  )
}

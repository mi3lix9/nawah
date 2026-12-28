// Small parts the proactive-Bot screens share: section titles, choice chips, the rooms a Bot is in, empty states.
import { connectionsOn, type Store, type TaskNames } from "@nawah/client"
import type { Automation, AutomationOutcome, ConnectionKind } from "@nawah/contracts"
import { type ReactNode, useEffect } from "react"
import { reloadGroup } from "../group/data.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { IconName } from "../../ui/index.ts"
import { loadConnections } from "./data.ts"

export const SectionTitle = ({ title, hint, end }: { title: string; hint?: string; end?: ReactNode }) => (
  <div className="flex items-end gap-3">
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <h3 className="text-sub font-semibold">{title}</h3>
      {hint ? <p className="text-meta text-muted">{hint}</p> : null}
    </div>
    {end}
  </div>
)

/** The picture of a Connection's kind. */
export const connectionIcon = (kind: ConnectionKind): IconName =>
  ({ email: "mail", "web-chat": "globe", telegram: "send", webhook: "link" } as const)[kind]

/** The picture of what starts a task. */
export const taskIcon = (a: Pick<Automation, "when">): IconName =>
  (
    {
      once: "bell",
      weekly: "sun",
      interval: "clock",
      "check-in": "eye",
      event: "users",
      webhook: "link",
      connection: "link",
    } as const
  )[a.when._tag]

export const OUTCOME_CLASS: Record<AutomationOutcome, string> = {
  queued: "text-muted",
  running: "text-accent-text",
  posted: "text-ink-2",
  silent: "text-muted",
  skipped: "text-muted",
  missed: "text-warn",
  failed: "text-danger",
}

export const outcomeWords = (o: AutomationOutcome) => t(`ag.outcome.${o}`)

/** Rooms a Bot is a member of, across my loaded Groups: where its automations may post. */
export const botRooms = (store: Store, botId: string) =>
  Object.values(store.groups).flatMap((view) =>
    view.members.some((m) => m.memberId === botId)
      ? view.rooms.map((r) => ({
          groupId: view.group.id as string,
          groupName: view.group.name,
          roomId: r.room.id as string,
          conversationId: r.room.conversationId as string,
          name: r.room.name,
        }))
      : [],
  )

/** Where a Bot's tasks can watch and post: the Rooms, Groups and Connections it is near, loaded, and their names. */
export const useBotPlaces = (botId: string) => {
  const session = useSession()
  const { store } = useSessionState()
  useMyGroups()
  const rooms = botRooms(store, botId)
  const groups = [...new Map(rooms.map((r) => [r.groupId, r.groupName]))].map(([id, name]) => ({ id, name }))
  const key = groups.map((g) => g.id).join(",")
  useEffect(() => {
    for (const g of groups)
      if (!session.getState().store.connections[g.id]) void loadConnections(session, g.id).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key])
  const connections = connectionsOn(store) ? groups.flatMap((g) => store.connections[g.id] ?? []) : []
  const names: TaskNames = {
    place: (groupId, roomId) => {
      const room = roomId === null ? undefined : rooms.find((r) => r.roomId === roomId)
      const name = room ? iso(`#${room.name}`) : store.groups[groupId]?.group.name
      return name ? iso(name) : null
    },
    room: (conversationId) => {
      const room = rooms.find((r) => r.conversationId === conversationId)
      return room ? iso(`${room.groupName} › #${room.name}`) : null
    },
    connection: (id) => {
      const name = connections.find((c) => c.id === id)?.name
      return name ? iso(name) : null
    },
  }
  return { rooms, groups, connections, names }
}

/** Loads every Group on my home list once, so pickers can list their rooms. */
export const useMyGroups = () => {
  const session = useSession()
  const { store } = useSessionState()
  const ids = store.home.flatMap((r) => (r.type === "group" ? [r.group.id as string] : []))
  const key = ids.join(",")
  useEffect(() => {
    for (const id of ids) if (!session.getState().store.groups[id]) void reloadGroup(session, id).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key])
}

export const rowClass = "flex flex-col divide-y divide-[var(--rule)] rounded-card border border-rule bg-bg"

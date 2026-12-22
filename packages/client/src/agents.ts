// Store appliers for proactive Bots (specs/bot-platform/SPEC.md): automations and their runs, team runs,
// Connections and outside people. Every RPC answer and live event goes through one of these.
import type {
  AgentActivity,
  Automation,
  AutomationRun,
  Connection,
  Message,
  OutsideContact,
  RosterEntry,
  TeamRun,
} from "@nawah/contracts"
import { isOutsideMember } from "@nawah/contracts"
import { connectionsOn } from "./serverRules.ts"
import type { Store } from "./store.ts"

const byCreated = (a: Automation, b: Automation) => a.createdAt - b.createdAt

const upsertIn = <A extends { readonly id: string }>(list: ReadonlyArray<A>, item: A): ReadonlyArray<A> =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]

export const withAutomations = (s: Store, botId: string, list: ReadonlyArray<Automation>): Store => ({
  ...s,
  automations: { ...s.automations, [botId]: [...list].sort(byCreated) },
})

export const withGroupAutomations = (s: Store, groupId: string, list: ReadonlyArray<Automation>): Store => ({
  ...s,
  groupAutomations: { ...s.groupAutomations, [groupId]: [...list].sort(byCreated) },
})

/** A saved or changed automation: in its Bot's list (when loaded) and every Group list that has it. */
export const upsertAutomation = (s: Store, a: Automation): Store => ({
  ...s,
  automations: { ...s.automations, [a.botId]: [...upsertIn(s.automations[a.botId] ?? [], a)].sort(byCreated) },
  groupAutomations: Object.fromEntries(
    Object.entries(s.groupAutomations).map(([g, list]) => [g, list.map((x) => (x.id === a.id ? a : x))]),
  ),
})

export const removeAutomation = (s: Store, id: string, botId: string): Store => ({
  ...s,
  automations: { ...s.automations, [botId]: (s.automations[botId] ?? []).filter((a) => a.id !== id) },
  groupAutomations: Object.fromEntries(
    Object.entries(s.groupAutomations).map(([g, list]) => [g, list.filter((x) => x.id !== id)]),
  ),
})

export const withRuns = (s: Store, automationId: string, runs: ReadonlyArray<AutomationRun>, more: boolean): Store => ({
  ...s,
  automationRuns: {
    ...s.automationRuns,
    [automationId]: more ? [...(s.automationRuns[automationId] ?? []), ...runs] : runs,
  },
})

/** A run started or ended: newest first in its automation's history, and in the Bot's activity when loaded. */
export const upsertRun = (s: Store, run: AutomationRun): Store => {
  const runs = s.automationRuns[run.automationId] ?? []
  const nextRuns = runs.some((r) => r.id === run.id)
    ? runs.map((r) => (r.id === run.id ? run : r))
    : [run, ...runs].sort((a, b) => b.startedAt - a.startedAt)
  const act = s.agentActivity[run.botId]
  const live = run.outcome === "running" || run.outcome === "queued"
  const activity: AgentActivity | undefined = act && {
    ...act,
    running: live ? upsertIn(act.running, run) : act.running.filter((r) => r.id !== run.id),
    recent: live
      ? act.recent.filter((r) => r.id !== run.id)
      : [run, ...act.recent.filter((r) => r.id !== run.id)].slice(0, 30),
  }
  return {
    ...s,
    automationRuns: { ...s.automationRuns, [run.automationId]: nextRuns },
    agentActivity: activity ? { ...s.agentActivity, [run.botId]: activity } : s.agentActivity,
  }
}

export const withActivityArea = (s: Store, botId: string, activity: AgentActivity): Store => ({
  ...s,
  agentActivity: { ...s.agentActivity, [botId]: activity },
})

export const withNotes = (s: Store, botId: string, notes: string): Store => ({
  ...s,
  agentNotes: { ...s.agentNotes, [botId]: notes },
})

export const withRoster = (s: Store, botId: string, roster: ReadonlyArray<RosterEntry>): Store => ({
  ...s,
  rosters: { ...s.rosters, [botId]: roster },
})

/** A team run, by its Thread root; also in the activity of every loaded Bot that took a step. */
export const upsertTeamRun = (s: Store, run: TeamRun): Store => {
  const bots = new Set(run.steps.map((x) => x.botId as string))
  return {
    ...s,
    teamRuns: { ...s.teamRuns, [run.rootMessageId]: run },
    agentActivity: Object.fromEntries(
      Object.entries(s.agentActivity).map(([botId, a]) => [
        botId,
        bots.has(botId) ? { ...a, teamRuns: upsertIn(a.teamRuns, run) } : a,
      ]),
    ),
  }
}

export const withConnections = (s: Store, groupId: string, list: ReadonlyArray<Connection>): Store => ({
  ...s,
  connections: { ...s.connections, [groupId]: list },
})

export const upsertConnection = (s: Store, c: Connection): Store => ({
  ...s,
  connections: { ...s.connections, [c.groupId]: upsertIn(s.connections[c.groupId] ?? [], c) },
})

export const removeConnection = (s: Store, id: string, groupId: string): Store => ({
  ...s,
  connections: { ...s.connections, [groupId]: (s.connections[groupId] ?? []).filter((c) => c.id !== id) },
})

export const withContacts = (s: Store, roomId: string, list: ReadonlyArray<OutsideContact>): Store => ({
  ...s,
  outsideContacts: { ...s.outsideContacts, [roomId]: list },
})

/** The enabled Connections that land in a room: the composer offers Reply / Internal note there. */
export const roomConnections = (s: Store, roomId: string): ReadonlyArray<Connection> =>
  connectionsOn(s)
    ? Object.values(s.connections)
        .flat()
        .filter((c) => c.roomId === roomId && c.enabled)
    : []

/** An outside person, by their `x_…` id, from any loaded room. */
export const outsideContact = (s: Store, memberId: string): OutsideContact | undefined =>
  isOutsideMember(memberId)
    ? Object.values(s.outsideContacts)
        .flat()
        .find((c) => c.id === memberId)
    : undefined

/** The run a Thread shows its capsule for: running, or stopped at a limit (Continue). */
export const liveTeamRun = (s: Store, rootMessageId: string | null): TeamRun | null => {
  if (!rootMessageId) return null
  const run = s.teamRuns[rootMessageId]
  return run && (run.state === "running" || run.state === "limit") ? run : null
}

/** The Bots in a run, in the order they first took a step. */
export const teamRunBots = (run: TeamRun): ReadonlyArray<string> => [...new Set(run.steps.map((x) => x.botId))]

/** "Internal" messages are shown yellow and never sent out. */
export const isInternal = (m: Message) => m.visibility === "internal"

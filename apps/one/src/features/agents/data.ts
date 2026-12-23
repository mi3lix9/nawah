// Loads for proactive Bots (specs/bot-platform/SPEC.md): each call applies its answer with @nawah/client's appliers,
// and live events keep it current after that. Screens call these from an effect when they open.
import {
  loadNotes as loadNotesOf,
  type Store,
  upsertAutomation,
  upsertConnection,
  upsertTeamRun,
  withActivityArea,
  withAutomations,
  withConnections,
  withContacts,
  withGroupAutomations,
  withNotes,
  withRoster,
  withRuns,
} from "@nawah/client"
import type { Automation, AutomationDraft, Bot, Connection, ConnectionDraft, GroupId } from "@nawah/contracts"
import { useEffect, useState } from "react"
import type { Session } from "../../session/session.ts"
import { useSession } from "../../session/provider.tsx"

const quiet = () => {}

export const loadAutomations = (session: Session, botId: string) =>
  session
    .call("automations.list", { botId: botId as never })
    .then((list) => session.update((s) => withAutomations(s, botId, list)))

export const loadRuns = (session: Session, automationId: string, before: number | null = null) =>
  session.call("automations.runs", { id: automationId as never, before: before as never }).then((runs) => {
    session.update((s) => withRuns(s, automationId, runs, before !== null))
    return runs.length
  })

export const loadActivityArea = (session: Session, botId: string) =>
  session
    .call("agents.activity", { botId: botId as never })
    .then((a) => session.update((s) => withActivityArea(s, botId, a)))

export const loadNotes = (session: Session, botId: string) =>
  session.call("agents.notes", { botId: botId as never }).then((n) => session.update((s) => withNotes(s, botId, n)))

/** `key`: a Bot's id and a Group's, with a space between. */
export const loadGroupNotes = (session: Session, key: string) => {
  const [botId, groupId] = key.split(" ") as [Bot["id"], GroupId]
  return session.run((call) => loadNotesOf(call, botId, groupId)).then(session.update)
}

/** The models a computer offers; once is enough. */
export const loadModels = (session: Session, connectorId: string) =>
  session.getState().store.models[connectorId]
    ? Promise.resolve()
    : session
        .call("connectors.models", { connectorId: connectorId as never })
        .then((models) => session.update((s) => ({ ...s, models: { ...s.models, [connectorId]: models } })))

export const loadProjects = (session: Session, connectorId: string) =>
  session
    .call("connectors.projects", { connectorId: connectorId as never })
    .then((projects) => session.update((s) => ({ ...s, projects: { ...s.projects, [connectorId]: projects } })))

export const loadRoster = (session: Session, botId: string) =>
  session.call("agents.roster", { botId: botId as never }).then((r) => session.update((s) => withRoster(s, botId, r)))

export const loadConnections = (session: Session, groupId: string) =>
  session
    .call("connections.list", { groupId: groupId as never })
    .then((list) => session.update((s) => withConnections(s, groupId, list)), quiet)

export const loadGroupAutomations = (session: Session, groupId: string) =>
  session
    .call("automations.inGroup", { groupId: groupId as never })
    .then((list) => session.update((s) => withGroupAutomations(s, groupId, list)), quiet)

export const loadContacts = (session: Session, roomId: string) =>
  session
    .call("connections.contacts", { roomId: roomId as never })
    .then((list) => session.update((s) => withContacts(s, roomId, list)), quiet)

export const loadTeamRun = (session: Session, conversationId: string, rootMessageId: string) =>
  session
    .call("teamRuns.get", { conversationId: conversationId as never, rootMessageId: rootMessageId as never })
    .then((run) => run && session.update((s) => upsertTeamRun(s, run)), quiet)

/** Runs `load` once per key while the screen is open (nothing for a null key): why it failed, and a way to try again. */
export const useLoad = (key: string | null, load: (session: Session, key: string) => Promise<unknown>) => {
  const session = useSession()
  const [error, setError] = useState<string | null>(null)
  const run = () => {
    setError(null)
    if (key) load(session, key).catch((e: Error) => setError(e.message))
  }
  useEffect(run, [session, key])
  return { error, retry: run }
}

export const saveAutomation = (session: Session, botId: string, id: string | null, draft: AutomationDraft) =>
  session.call("automations.save", { botId: botId as never, id: id as never, draft }).then((a: Automation) => {
    session.update((s) => upsertAutomation(s, a))
    return a
  })

export const saveConnection = (session: Session, groupId: string, id: string | null, draft: ConnectionDraft) =>
  session.call("connections.save", { groupId: groupId as never, id: id as never, draft }).then((c: Connection) => {
    session.update((s) => upsertConnection(s, c))
    return c
  })

/** A saved Bot replaces its copies: my list and every loaded conversation's members. */
export const withBot = (s: Store, bot: Bot): Store => ({
  ...s,
  bots: s.bots.map((b) => (b.bot.id === bot.id ? { ...b, bot } : b)),
  conversations: Object.fromEntries(
    Object.entries(s.conversations).map(([id, v]) => [
      id,
      { ...v, members: { ...v.members, bots: v.members.bots.map((b) => (b.bot.id === bot.id ? { ...b, bot } : b)) } },
    ]),
  ),
})

/** The editable part of a saved automation. */
export const draftOf = (a: Automation): AutomationDraft => ({
  name: a.name,
  enabled: a.enabled,
  when: a.when,
  prompt: a.prompt,
  target: a.target,
  activeHours: a.activeHours,
  timeZone: a.timeZone,
  thread: a.thread,
  skipIfNothingNew: a.skipIfNothingNew,
})

/** The device's time zone, for new automations. */
export const deviceZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

// Loads for proactive Bots (specs/bot-platform/SPEC.md): each call applies its answer with @nawah/client's appliers,
// and live events keep it current after that. Screens call these from an effect when they open.
import {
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
import type { Automation, AutomationDraft, Bot, Connection, ConnectionDraft } from "@nawah/contracts"
import { useEffect } from "react"
import type { Session } from "../../session/session.ts"
import { useSession } from "../../session/provider.tsx"

const quiet = () => {}

export const loadAutomations = (session: Session, botId: string) =>
  session
    .call("automations.list", { botId: botId as never })
    .then((list) => session.update((s) => withAutomations(s, botId, list)), quiet)

export const loadRuns = (session: Session, automationId: string, before: number | null = null) =>
  session.call("automations.runs", { id: automationId as never, before: before as never }).then((runs) => {
    session.update((s) => withRuns(s, automationId, runs, before !== null))
    return runs.length
  })

export const loadActivityArea = (session: Session, botId: string) =>
  session
    .call("agents.activity", { botId: botId as never })
    .then((a) => session.update((s) => withActivityArea(s, botId, a)), quiet)

export const loadNotes = (session: Session, botId: string) =>
  session
    .call("agents.notes", { botId: botId as never })
    .then((n) => session.update((s) => withNotes(s, botId, n)), quiet)

export const loadRoster = (session: Session, botId: string) =>
  session
    .call("agents.roster", { botId: botId as never })
    .then((r) => session.update((s) => withRoster(s, botId, r)), quiet)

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

/** Runs `load` once per key while the screen is open (nothing for a null key). */
export const useLoad = (key: string | null, load: (session: Session, key: string) => Promise<unknown>) => {
  const session = useSession()
  useEffect(() => {
    if (key) void load(session, key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, key])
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

type AgentPatch = Partial<Pick<Bot, "initiative" | "role" | "askAccess" | "gates" | "teamLimits">>

/** `agents.updateBot`, shown at once; a failure puts the old Bot back and rejects. */
export const patchAgent = (session: Session, bot: Bot, patch: AgentPatch) => {
  session.update((s) => withBot(s, { ...bot, ...patch }))
  return session.call("agents.updateBot", { botId: bot.id, ...patch }).then(
    (next) => session.update((s) => withBot(s, next)),
    (e: Error) => {
      session.update((s) => withBot(s, bot))
      throw e
    },
  )
}

/** The device's time zone, for new automations. */
export const deviceZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

// The fake server's proactive Bots (specs/bot-platform/SPEC.md): automations with believable next times, runs that
// post a reply after a moment, Bot notes, the activity area, rosters, team runs, Connections and outside people.
// Same limits and owner checks as AgentRpcs on the server; every change pushes its live event.
import {
  type AgentActivity,
  type Automation,
  type AutomationDraft,
  type AutomationRun,
  type Bot,
  type Connection,
  type ConnectionDraft,
  type Gates,
  type Initiative,
  type AskAccess,
  type TeamLimits,
  MAX_AUTOMATIONS_PER_BOT,
  MAX_CONNECTIONS_PER_GROUP,
  type Message,
  type OutsideContact,
  type RosterEntry,
  type TeamRun,
} from "@nawah/contracts"
import { AUTOMATION_QUIET_REF, AUTOMATION_RUN_REF, nextAutomationAt, triggerWords } from "../agentWords.ts"
import { notesKey } from "../botKinds.ts"
import type { FakeDb } from "./db.ts"
import { FakeError } from "./db.ts"

const id = <T>(s: string | null) => s as T
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const ZONE = "Asia/Riyadh"

const secret = () => Math.random().toString(36).slice(2, 12)

export class FakeAgents {
  readonly automations = new Map<string, Automation>()
  readonly runs: Array<AutomationRun> = []
  readonly notes = new Map<string, string>()
  readonly teamRuns = new Map<string, TeamRun>()
  readonly connections = new Map<string, Connection>()
  readonly contacts: Array<OutsideContact> = []

  constructor(private readonly db: FakeDb) {}

  // ---- Bot settings ------------------------------------------------------------------------------------------

  updateBot(
    botId: string,
    patch: {
      initiative?: Initiative
      role?: string
      askAccess?: AskAccess
      gates?: Gates
      gatesFollowMode?: boolean
      teamLimits?: TeamLimits
    },
  ): Bot {
    const bot = this.db.ownBot(botId)
    const next: Bot = { ...bot, ...patch }
    // Like the server: another promise or spend was set by hand; while they follow the mode, "always" is stored.
    const byHand = next.gates.promise !== "always" || next.gates.spend !== "always"
    const gatesFollowMode = patch.gatesFollowMode ?? (next.gatesFollowMode && !byHand)
    const gates: Gates = gatesFollowMode ? { ...next.gates, promise: "always", spend: "always" } : next.gates
    return this.db.saveBot({ ...next, gates, gatesFollowMode })
  }

  /** Where the notes of a place are kept: the Bot Chat's, or a Group's the Bot is in. */
  private notesAt(botId: string, groupId: string | null) {
    this.db.ownBot(botId)
    if (groupId !== null && !this.db.members.some((m) => m.groupId === groupId && m.memberId === botId))
      throw new FakeError("Invalid", "This Bot isn't in the Group")
    return notesKey(botId, groupId)
  }

  getNotes(botId: string, groupId: string | null = null) {
    return this.notes.get(this.notesAt(botId, groupId)) ?? ""
  }

  setNotes(botId: string, notes: string, groupId: string | null = null) {
    this.notes.set(this.notesAt(botId, groupId), notes)
  }

  pause(automationId: string) {
    const a = this.automations.get(automationId)
    if (a) this.emitAutomation({ ...a, enabled: false })
  }

  // ---- Automations -------------------------------------------------------------------------------------------

  /** As the owner reads it: `nextAt` from now, like the scheduler would set it. */
  private view(a: Automation): Automation {
    const nextAt = a.enabled ? nextAutomationAt(a.when, this.db.now(), a.timeZone, a.lastRunAt) : null
    return { ...a, nextAt }
  }

  private emitAutomation(a: Automation) {
    const v = this.view(a)
    this.automations.set(a.id, v)
    this.db.emit({ _tag: "AutomationUpserted", automation: v })
    return v
  }

  private owned(automationId: string) {
    const a = this.automations.get(automationId)
    if (!a) throw new FakeError("NotFound", "automation")
    this.db.ownBot(a.botId)
    return a
  }

  list(botId: string) {
    this.db.ownBot(botId)
    return [...this.automations.values()].filter((a) => a.botId === botId).map((a) => this.view(a))
  }

  save(botId: string, automationId: string | null, draft: AutomationDraft): Automation {
    const bot = this.db.ownBot(botId)
    if (draft.target._tag === "bot-chat" && bot.kind === "group")
      throw new FakeError("Invalid", "This Bot has no Bot Chat: pick a room of its Group")
    if (draft.target._tag === "conversation") {
      const parts = this.db.participants.get(draft.target.conversationId)
      if (!parts?.has(botId)) throw new FakeError("Invalid", "The Bot isn't in that conversation")
    }
    if (automationId === null) {
      if (this.list(botId).length >= MAX_AUTOMATIONS_PER_BOT)
        throw new FakeError("Invalid", `At most ${MAX_AUTOMATIONS_PER_BOT} automations per Bot`)
      const a: Automation = {
        ...draft,
        id: id(this.db.nextId("au")),
        botId: id(botId),
        createdBy: "owner",
        scratch: "",
        nextAt: null,
        lastRunAt: null,
        lastOutcome: null,
        failures: 0,
        webhookUrl: draft.when._tag === "webhook" ? this.hookUrl() : null,
        createdAt: this.db.now(),
      }
      return this.emitAutomation(a)
    }
    const old = this.owned(automationId)
    const webhookUrl = draft.when._tag === "webhook" ? (old.webhookUrl ?? this.hookUrl()) : null
    return this.emitAutomation({ ...old, ...draft, webhookUrl, failures: draft.enabled ? 0 : old.failures })
  }

  private hookUrl() {
    return `http://localhost:4410/api/hooks/automations/${this.db.nextId("au")}/${secret()}`
  }

  remove(automationId: string) {
    const a = this.owned(automationId)
    this.automations.delete(a.id)
    this.db.emit({ _tag: "AutomationRemoved", id: a.id, botId: a.botId })
  }

  rotate(automationId: string) {
    const a = this.owned(automationId)
    if (a.when._tag !== "webhook") throw new FakeError("Invalid", "Only a webhook has a URL")
    return this.emitAutomation({ ...a, webhookUrl: this.hookUrl() })
  }

  runsOf(automationId: string, before: number | null) {
    this.owned(automationId)
    return this.runs
      .filter((r) => r.automationId === automationId && (before === null || r.startedAt < before))
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 50)
  }

  inGroup(groupId: string) {
    this.db.requireRole(groupId, false)
    const bots = new Set(this.db.members.filter((m) => m.groupId === groupId).map((m) => m.memberId as string))
    return [...this.automations.values()].filter((a) => bots.has(a.botId)).map((a) => this.view(a))
  }

  private botChat(botId: string) {
    for (const c of this.db.conversations.values())
      if (c.kind === "bot-chat" && c.botId === botId) return c.id as string
    return this.db.openBotChat(botId).id as string
  }

  private upsertRun(run: AutomationRun) {
    const at = this.runs.findIndex((r) => r.id === run.id)
    if (at >= 0) this.runs[at] = run
    else this.runs.push(run)
    this.db.emit({ _tag: "AutomationRunUpserted", run })
    return run
  }

  /** "Run now" / "Test": a running run at once, then after a moment the reply (or a quiet run). */
  runNow(automationId: string, sample?: string): AutomationRun {
    const a = this.owned(automationId)
    const run = this.upsertRun({
      id: id(this.db.nextId("ar")),
      automationId: a.id,
      botId: a.botId,
      turnId: id(this.db.nextId("t")),
      outcome: "running",
      reason: sample ? "Test" : "Run now",
      messageId: null,
      conversationId: null,
      summary: null,
      startedAt: this.db.now(),
      endedAt: null,
    })
    this.db.botStatus.set(a.botId, { botId: id(a.botId), state: "working", detail: a.name })
    this.db.emit({ _tag: "BotStatusChanged", status: this.db.botStatus.get(a.botId)! })
    setTimeout(() => this.finishRun(a, run, sample), 1800 * this.db.delay)
    return run
  }

  private finishRun(a: Automation, run: AutomationRun, sample?: string) {
    const quiet = a.target._tag === "quiet"
    let message: Message | null = null
    if (!quiet) {
      const conversationId = a.target._tag === "conversation" ? a.target.conversationId : this.botChat(a.botId)
      // Like the server: a system line in the target, and the reply threads under it.
      const root = this.db.insertMessage({
        conversationId,
        authorId: a.botId,
        kind: "system",
        ref: AUTOMATION_RUN_REF,
        body: a.name,
      })
      Object.assign(root, { threadTitle: a.name })
      this.db.publish(root)
      message = this.db.insertMessage({
        conversationId,
        threadRootId: root.id,
        authorId: a.botId,
        kind: "bot-reply",
        body: sample
          ? `Test run with your sample:\n\n> ${sample.slice(0, 200)}\n\nThis is what I'd post.`
          : `${a.name}: nothing urgent. 2 Threads wait on you, and the release checklist is half done.`,
      })
      Object.assign(message, { automation: { id: a.id, name: a.name, kind: a.when._tag } })
      this.db.publish(message)
    }
    const done = this.upsertRun({
      ...run,
      outcome: quiet ? "silent" : "posted",
      messageId: message?.id ?? null,
      conversationId: message?.conversationId ?? null,
      summary: quiet ? "Nothing new" : "Posted a summary",
      endedAt: this.db.now(),
    })
    this.db.botStatus.set(a.botId, { botId: id(a.botId), state: "idle", detail: null })
    this.db.emit({ _tag: "BotStatusChanged", status: this.db.botStatus.get(a.botId)! })
    const cur = this.automations.get(a.id)
    if (cur) this.emitAutomation({ ...cur, lastRunAt: done.startedAt, lastOutcome: done.outcome })
  }

  activity(botId: string): AgentActivity {
    this.db.ownBot(botId)
    const mine = this.runs.filter((r) => r.botId === botId).sort((a, b) => b.startedAt - a.startedAt)
    return {
      botId: id(botId),
      running: mine.filter((r) => r.outcome === "running" || r.outcome === "queued"),
      upcoming: this.list(botId)
        .filter((a) => a.nextAt !== null)
        .sort((a, b) => a.nextAt! - b.nextAt!)
        .map((a) => ({ automationId: a.id, name: a.name, at: a.nextAt! })),
      recent: mine.filter((r) => r.outcome !== "running" && r.outcome !== "queued").slice(0, 20),
      teamRuns: [...this.teamRuns.values()].filter((r) => r.steps.some((x) => x.botId === botId)),
    }
  }

  /** Bots this one may hand work to: their `askAccess` lets it ask. */
  roster(botId: string): Array<RosterEntry> {
    const me = this.db.ownBot(botId)
    const groupsOf = (b: string) =>
      new Set(this.db.members.filter((m) => m.memberId === b).map((m) => m.groupId as string))
    const mine = groupsOf(botId)
    return [...this.db.bots.values()]
      .filter((b) => b.id !== botId)
      .filter(
        (b) =>
          (b.askAccess === "mine" && b.ownerId === me.ownerId) ||
          (b.askAccess === "group" && [...groupsOf(b.id)].some((g) => mine.has(g))),
      )
      .map((b) => ({ botId: b.id, handle: b.handle, displayName: b.displayName, role: b.role }))
  }

  // ---- Team runs ---------------------------------------------------------------------------------------------

  teamRun(rootMessageId: string) {
    return [...this.teamRuns.values()].find((r) => r.rootMessageId === rootMessageId) ?? null
  }

  private setRun(run: TeamRun) {
    this.teamRuns.set(run.id, run)
    this.db.emit({ _tag: "TeamRunUpserted", run })
    return run
  }

  stop(runId: string) {
    const run = this.teamRuns.get(runId)
    if (!run) throw new FakeError("NotFound", "team run")
    const now = this.db.now()
    return this.setRun({
      ...run,
      state: "stopped",
      endedAt: now,
      steps: run.steps.map((x) => (x.endedAt === null ? { ...x, state: "stopped", endedAt: now } : x)),
    })
  }

  continueRun(runId: string) {
    const run = this.teamRuns.get(runId)
    if (!run) throw new FakeError("NotFound", "team run")
    if (run.starterId !== this.db.meId) throw new FakeError("Forbidden", "Only who started the run can continue it")
    if (run.state !== "limit") throw new FakeError("Invalid", "The run isn't waiting")
    return this.setRun({ ...run, state: "running", maxSteps: run.steps.length + 12 })
  }

  // ---- Connections -------------------------------------------------------------------------------------------

  connectionsOf(groupId: string) {
    this.db.requireRole(groupId, false)
    return [...this.connections.values()].filter((c) => c.groupId === groupId)
  }

  private address(kind: Connection["kind"], key: string, name: string) {
    switch (kind) {
      case "webhook":
        return `http://localhost:4410/api/hooks/connections/${key}/${secret()}`
      case "email":
        return `${key}@in.nawah.dev`
      case "telegram":
        return `@${name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .slice(0, 24)}_bot`
      case "web-chat":
        return `http://localhost:4410/api/webchat/${key}.js`
    }
  }

  saveConnection(groupId: string, connectionId: string | null, draft: ConnectionDraft): Connection {
    this.db.requireRole(groupId, true)
    const room = this.db.rooms.get(draft.roomId)
    if (!room || room.groupId !== groupId) throw new FakeError("Invalid", "Pick a room of this Group")
    if (draft.kind === "telegram" && connectionId === null && !draft.secret)
      throw new FakeError("Invalid", "Paste the bot token from @BotFather")
    const old = connectionId ? this.connections.get(connectionId) : undefined
    if (connectionId && !old) throw new FakeError("NotFound", "connection")
    if (!old && this.connectionsOf(groupId).length >= MAX_CONNECTIONS_PER_GROUP)
      throw new FakeError("Invalid", `At most ${MAX_CONNECTIONS_PER_GROUP} Connections per Group`)
    const cid = old?.id ?? this.db.nextId("cn")
    const c: Connection = {
      id: id(cid),
      groupId: id(groupId),
      roomId: draft.roomId,
      kind: draft.kind,
      name: draft.name,
      enabled: draft.enabled,
      address: old?.kind === draft.kind ? old.address : this.address(draft.kind, cid, draft.name),
      fromAddress: draft.fromAddress ?? old?.fromAddress ?? null,
      lastError: draft.enabled ? null : (old?.lastError ?? null),
      createdAt: old?.createdAt ?? this.db.now(),
    }
    this.connections.set(c.id, c)
    this.db.emit({ _tag: "ConnectionUpserted", connection: c })
    return c
  }

  rotateConnectionKey(connectionId: string): Connection {
    const c = this.connections.get(connectionId)
    if (!c) throw new FakeError("NotFound", "connection")
    this.db.requireRole(c.groupId, true)
    if (c.kind !== "webhook" && c.kind !== "email")
      throw new FakeError("Invalid", "Only a webhook or email Connection has a key in its address")
    const address =
      c.kind === "email" ? `${c.id}+${secret().slice(0, 10)}@in.nawah.dev` : this.address(c.kind, c.id, c.name)
    const next: Connection = { ...c, address }
    this.connections.set(c.id, next)
    this.db.emit({ _tag: "ConnectionUpserted", connection: next })
    return next
  }

  removeConnection(connectionId: string) {
    const c = this.connections.get(connectionId)
    if (!c) throw new FakeError("NotFound", "connection")
    this.db.requireRole(c.groupId, true)
    this.connections.delete(c.id)
    this.db.emit({ _tag: "ConnectionRemoved", id: c.id, groupId: c.groupId })
  }

  contactsIn(roomId: string) {
    const ids = new Set([...this.connections.values()].filter((c) => c.roomId === roomId).map((c) => c.id as string))
    return this.contacts.filter((x) => ids.has(x.connectionId))
  }

  setOwner(rootMessageId: string, owner: string | null) {
    const root = this.db.find(rootMessageId)
    if (!root) throw new FakeError("NotFound", "message")
    if (root.threadRootId !== null) throw new FakeError("Invalid", "Only a Thread has an owner")
    return this.db.replace({ ...root, threadOwner: id(owner) })
  }

  // ---- Demo data ---------------------------------------------------------------------------------------------

  seed() {
    const db = this.db
    const t0 = db.now()
    const at = (ago: number) => t0 - ago
    const atlas = db.bots.get("b_atlas")!
    db.bots.set(atlas.id, {
      ...atlas,
      initiative: "full",
      role: "Plans work and hands it out. Reports back in the Thread.",
      askAccess: "mine",
    })
    const teammate = (key: string, handle: string, displayName: string, role: string): string => {
      const b: Bot = {
        ...atlas,
        id: id(`b_${key}`),
        handle,
        displayName,
        role,
        initiative: "schedules",
        createdAt: at(4 * DAY),
      }
      db.bots.set(b.id, b)
      db.botStatus.set(b.id, { botId: b.id, state: "idle", detail: null })
      db.members.push({ groupId: id("g_team"), memberId: id(b.id), role: "member", joinedAt: at(4 * DAY), roleIds: [] })
      for (const c of db.conversations.values())
        if (c.kind === "room" && c.groupId === "g_team") db.participants.get(c.id)!.set(b.id, 0)
      return b.id
    }
    const coder = teammate(
      "coder",
      "coder",
      "Coder",
      "Builds and fixes front-end code. Hand me a task with a link. I push a branch, then mention @qa.",
    )
    const qa = teammate("qa", "qa", "QA", "Runs tests and reviews diffs. Sends failures back to @coder.")
    this.notes.set(
      atlas.id,
      "# What I keep in mind\n\n- Ali prefers short briefings, bullets first.\n- Releases go out on Thursdays.\n- Hussein reviews web PRs; Omar owns connector tests.\n",
    )

    // Atlas: a morning briefing, a check-in, and a follow-up it set itself.
    const auto = (
      key: string,
      draft: AutomationDraft,
      createdBy: "owner" | "bot",
      ago: number,
      last: { at: number; outcome: Automation["lastOutcome"] } | null,
    ) => {
      const a: Automation = {
        ...draft,
        id: id(`au_${key}`),
        botId: atlas.id,
        createdBy,
        scratch: "",
        nextAt: null,
        lastRunAt: last?.at ?? null,
        lastOutcome: last?.outcome ?? null,
        failures: 0,
        webhookUrl: draft.when._tag === "webhook" ? this.hookUrl() : null,
        createdAt: at(ago),
      }
      this.automations.set(a.id, this.view(a))
      return a
    }
    const base = {
      enabled: true,
      activeHours: null,
      timeZone: ZONE,
      thread: "continue" as const,
      skipIfNothingNew: false,
    }
    const briefing = auto(
      "briefing",
      {
        ...base,
        name: "Morning briefing",
        when: { _tag: "weekly", days: [0, 1, 2, 3, 4], time: "09:00" },
        prompt: "Brief me on what changed since yesterday: PR reviews, unanswered Threads in my Groups, today's plan.",
        target: { _tag: "bot-chat" },
      },
      "owner",
      3 * DAY,
      { at: at(5 * HOUR), outcome: "posted" },
    )
    const checkIn = auto(
      "checkin",
      {
        ...base,
        name: "Check-in",
        when: { _tag: "check-in", minutes: 30 },
        prompt: "Unanswered mentions of me older than 2 hours. Threads in #bugs with no reply. CI failures on main.",
        target: { _tag: "bot-chat" },
        activeHours: { days: [0, 1, 2, 3, 4], start: "09:00", end: "19:00" },
        thread: "fresh",
        skipIfNothingNew: true,
      },
      "owner",
      3 * DAY,
      { at: at(12 * MIN), outcome: "silent" },
    )
    const follow = auto(
      "follow",
      {
        ...base,
        name: "Check Hussein replied",
        when: { _tag: "once", at: t0 + 3 * HOUR },
        prompt: "Check whether Hussein replied about the release notes. If not, remind him in #general.",
        target: { _tag: "bot-chat" },
      },
      "bot",
      HOUR,
      null,
    )
    auto(
      "deploys",
      {
        ...base,
        enabled: false,
        name: "Deploy notes",
        when: { _tag: "webhook" },
        prompt: "A deploy finished. Post what shipped, from the payload.",
        target: { _tag: "quiet" },
      },
      "owner",
      2 * DAY,
      null,
    )
    const run = (
      a: Automation,
      ago: number,
      outcome: AutomationRun["outcome"],
      reason: string,
      summary: string | null,
    ) =>
      this.runs.push({
        id: id(db.nextId("ar")),
        automationId: a.id,
        botId: a.botId,
        turnId: outcome === "skipped" ? null : id(db.nextId("t")),
        outcome,
        reason,
        messageId: null,
        conversationId: null,
        summary,
        startedAt: at(ago),
        endedAt: at(ago - MIN),
      })
    run(briefing, 5 * HOUR, "posted", triggerWords(briefing.when), "3 things today")
    run(briefing, DAY + 5 * HOUR, "posted", triggerWords(briefing.when), "PR #85 has 2 reviews")
    run(briefing, 2 * DAY + 5 * HOUR, "missed", triggerWords(briefing.when), "The computer was offline at 9:00")
    for (const [ago, outcome, summary] of [
      [12 * MIN, "silent", "Nothing new"],
      [42 * MIN, "silent", "Nothing new"],
      [72 * MIN, "posted", "Omar's flaky test needs you"],
      [102 * MIN, "silent", "Nothing new"],
      [15 * HOUR, "skipped", "Outside active hours"],
    ] as const)
      run(checkIn, ago, outcome, triggerWords(checkIn.when), summary)

    const chat = this.botChat(atlas.id)
    // Each run leaves a system line in the Bot chat (ref automation-run) and its reply threads under it.
    const runRoot = (a: Automation, ago: number) => {
      const root = db.insertMessage({
        conversationId: chat,
        authorId: atlas.id,
        kind: "system",
        ref: AUTOMATION_RUN_REF,
        body: a.name,
        createdAt: at(ago),
      })
      Object.assign(root, { threadTitle: a.name })
      return root
    }
    const reply = (body: string, ago: number, a: Automation, root = runRoot(a, ago + MIN / 2)) => {
      const m = db.insertMessage({
        conversationId: chat,
        threadRootId: root.id,
        authorId: atlas.id,
        kind: "bot-reply",
        body,
        createdAt: at(ago),
      })
      Object.assign(m, { automation: { id: a.id, name: a.name, kind: a.when._tag } })
      return root
    }
    reply(
      "Good morning. 3 things today:\n\n- PR #85 has 2 new reviews\n- Hussein hasn't answered the release notes question (2 h)\n- Standup moved to 10:30",
      5 * HOUR,
      briefing,
    )
    const checkRoot = reply("Omar's flaky checkout test failed twice more on main. Want me to look?", 72 * MIN, checkIn)
    for (const ago of [42 * MIN, 12 * MIN])
      db.insertMessage({
        conversationId: chat,
        threadRootId: checkRoot.id,
        authorId: atlas.id,
        kind: "system",
        ref: AUTOMATION_QUIET_REF,
        body: "Nothing new",
        createdAt: at(ago),
      })
    const asked = db.insertMessage({
      conversationId: chat,
      authorId: db.meId,
      body: "Remind Hussein if he hasn't replied by this afternoon",
      createdAt: at(60 * MIN),
    })
    db.insertMessage({
      conversationId: chat,
      authorId: atlas.id,
      kind: "bot-reply",
      threadRootId: asked.id,
      body: `Will do. I set a follow-up: **${follow.name}**, ${triggerWords(follow.when, t0)}.`,
      createdAt: at(59 * MIN),
    })
    db.participants.get(chat)!.set(db.meId, db.messages.get(chat)!.at(-1)!.seq)

    // A team run in #releases: Ali asks Atlas, Atlas hands to Coder, Coder to QA, QA back to Coder.
    const room = (name: string) => [...db.rooms.values()].find((r) => r.groupId === "g_team" && r.name === name)!
    const rel = room("releases").conversationId as string
    const root = db.insertMessage({
      conversationId: rel,
      authorId: db.meId,
      body: "@atlas ship the new pricing page, and get it reviewed",
      createdAt: at(30 * MIN),
    })
    const step = (bot: string, askedBy: string | null, body: string, ago: number) => {
      const m = db.insertMessage({
        conversationId: rel,
        threadRootId: root.id,
        authorId: bot,
        kind: "bot-reply",
        body,
        createdAt: at(ago),
      })
      Object.assign(m, { askedBy })
      return m
    }
    const s1 = step(
      atlas.id,
      null,
      "Plan:\n\n- @coder build the page from the Figma link\n- @qa review and run the e2e tests after Coder\n- I'll post the summary here",
      29 * MIN,
    )
    const s2 = step(coder, atlas.id, "Done: branch `feat/pricing`, 4 files. @qa it's yours.", 21 * MIN)
    const s3 = step(qa, coder, "2 tests fail on mobile width. @coder the card overflows at 360px.", 18 * MIN)
    const s4 = step(coder, qa, "Fixing the grid now.", 6 * MIN)
    const tr: TeamRun = {
      id: id("tr_pricing"),
      conversationId: id(rel),
      rootMessageId: root.id,
      starterId: id(db.meId),
      state: "running",
      maxSteps: 12,
      startedAt: at(30 * MIN),
      endedAt: null,
      steps: [
        {
          botId: atlas.id,
          turnId: id("t_tr1"),
          askedBy: null,
          messageId: s1.id,
          state: "done",
          startedAt: at(30 * MIN),
          endedAt: at(29 * MIN),
        },
        {
          botId: id(coder),
          turnId: id("t_tr2"),
          askedBy: atlas.id,
          messageId: s2.id,
          state: "done",
          startedAt: at(29 * MIN),
          endedAt: at(21 * MIN),
        },
        {
          botId: id(qa),
          turnId: id("t_tr3"),
          askedBy: id(coder),
          messageId: s3.id,
          state: "done",
          startedAt: at(21 * MIN),
          endedAt: at(18 * MIN),
        },
        {
          botId: id(coder),
          turnId: id("t_tr4"),
          askedBy: id(qa),
          messageId: s4.id,
          state: "done",
          startedAt: at(18 * MIN),
          endedAt: at(6 * MIN),
        },
        {
          botId: id(coder),
          turnId: id("t_tr5"),
          askedBy: id(qa),
          messageId: null,
          state: "running",
          startedAt: at(6 * MIN),
          endedAt: null,
        },
      ],
    }
    this.teamRuns.set(tr.id, tr)
    db.botStatus.set(coder, { botId: id(coder), state: "working", detail: "Fixing the grid" })

    // #support: an email Connection, an outside person, Atlas answering, and an internal note.
    const support = db.addRoom("g_team", "support", "s_general", "Customer email lands here", "📮")
    for (const b of [coder, qa]) db.participants.get(support.conversationId)!.set(b, 0)
    const email: Connection = {
      id: id("cn_email"),
      groupId: id("g_team"),
      roomId: support.id,
      kind: "email",
      name: "Support email",
      enabled: true,
      address: "cn_email@in.nawah.dev",
      fromAddress: "support@nawah.dev",
      lastError: null,
      createdAt: at(2 * DAY),
    }
    this.connections.set(email.id, email)
    this.connections.set("cn_tg", {
      id: id("cn_tg"),
      groupId: id("g_team"),
      roomId: room("general").id,
      kind: "telegram",
      name: "Nawah users",
      enabled: false,
      address: "@nawah_users_bot",
      fromAddress: null,
      lastError: "Telegram said the token was revoked. Paste a new one.",
      createdAt: at(5 * DAY),
    })
    const khalid: OutsideContact = {
      id: id("x_khalid"),
      connectionId: email.id,
      kind: "email",
      name: "Khalid Saeed",
      address: "khalid@acme.co",
      createdAt: at(3 * HOUR),
    }
    this.contacts.push(khalid)
    const sc = support.conversationId as string
    db.participants.get(sc)!.set(khalid.id, 0)
    const ticket = db.insertMessage({
      conversationId: sc,
      authorId: khalid.id,
      body: "Hi, the invoice PDF has been blank since yesterday. Can you check? Order 4471.",
      createdAt: at(3 * HOUR),
    })
    const list = db.messages.get(sc)!
    const set = (m: Message, patch: Partial<Message>) => {
      list[list.findIndex((x) => x.id === m.id)] = { ...db.find(m.id)!, ...patch }
    }
    const atlasAnswer = db.insertMessage({
      conversationId: sc,
      threadRootId: ticket.id,
      authorId: atlas.id,
      kind: "bot-reply",
      body: "Thanks Khalid. I can see order 4471: the PDF came out empty after yesterday's template change. We're fixing it and I'll send the invoice here.",
      createdAt: at(170 * MIN),
    })
    Object.assign(atlasAnswer, { via: "email" })
    const note = db.insertMessage({
      conversationId: sc,
      threadRootId: ticket.id,
      authorId: "p_hussein",
      body: "Third report this week. It's the new PDF template, @hassan can you look?",
      createdAt: at(150 * MIN),
    })
    Object.assign(note, { visibility: "internal" })
    set(ticket, { via: "email", threadTitle: "Invoice PDF is blank", threadOwner: id(atlas.id) })
    void s4
  }
}

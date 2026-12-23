// Templates (specs/bot-platform/SPEC.md §7): bundles of the six blocks, by area. A template never has its own
// screen or RPC: applying one asks which existing Bot plays each role, then `planTemplate` lists the normal RPC
// calls (Bot settings, Connections, automations) and `runPlan` makes them in order. Everything stays editable.
import type {
  AskAccess,
  AutomationDraft,
  AutomationTarget,
  AutomationTrigger,
  ConnectionDraft,
  ConnectionKind,
  Gates,
  Initiative,
  TeamLimits,
} from "@nawah/contracts"
import { DEFAULT_GATES } from "@nawah/contracts"
import { makeT, type Translation } from "@nawah/ui/i18n"

export type TemplateArea = "customers" | "team" | "community" | "people" | "personal"
export const TEMPLATE_AREAS: ReadonlyArray<TemplateArea> = ["customers", "team", "community", "people", "personal"]

/** The jobs a template needs a Bot for; the person picks one of their Bots for each. */
export type TemplateRole =
  | "front"
  | "eng"
  | "sales"
  | "lead"
  | "coder"
  | "qa"
  | "ops"
  | "faq"
  | "greeter"
  | "screener"
  | "assistant"

/** Where an automation's reply goes: the template's room, the event's Thread, the Bot chat. */
type TemplateTarget = "room" | "in-place" | "bot-chat" | "quiet"

/** A trigger as a template writes it: a Group event in the template's room, or a Connection the template adds. */
type TemplateWhen =
  | Exclude<AutomationTrigger, { readonly _tag: "event" } | { readonly _tag: "connection" }>
  | {
      readonly _tag: "event"
      readonly event: "member-joined" | "new-message" | "thread-closed" | "tag-added" | "no-reply"
      readonly tag?: string
      readonly idleMinutes?: number
    }
  /** The template's connection at this index. */
  | { readonly _tag: "connection"; readonly connection: number }

export interface TemplateAutomation {
  readonly role: TemplateRole
  readonly name: string
  readonly when: TemplateWhen
  readonly prompt: string
  readonly target: TemplateTarget
  readonly thread?: "continue" | "fresh"
  readonly skipIfNothingNew?: boolean
}

export interface TemplateBotSettings {
  readonly role: string
  readonly initiative?: Initiative
  readonly askAccess?: AskAccess
  readonly gates?: Partial<Gates>
  readonly teamLimits?: TeamLimits
}

export interface TemplateConnection {
  readonly kind: ConnectionKind
  readonly name: string
  readonly fromAddress?: string
}

export interface AgentTemplate {
  readonly id: string
  readonly area: TemplateArea
  readonly emoji: string
  /** Every role, in the order the picker asks. */
  readonly roles: ReadonlyArray<TemplateRole>
  readonly bots: Partial<Record<TemplateRole, TemplateBotSettings>>
  readonly connections: ReadonlyArray<TemplateConnection>
  readonly automations: ReadonlyArray<TemplateAutomation>
  /** Needs a room of the Group (its connections and room posts land there). Personal ones don't. */
  readonly needsRoom: boolean
}

const WEEKDAYS = [0, 1, 2, 3, 4]
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]

export const AGENT_TEMPLATES: ReadonlyArray<AgentTemplate> = [
  // ---- Customers
  {
    id: "support",
    area: "customers",
    emoji: "🎧",
    roles: ["front", "eng"],
    needsRoom: true,
    bots: {
      front: {
        role: "Answers customers who write in. Hands bugs to @eng with a short summary.",
        gates: { sendOutside: "unsure", promise: "always" },
      },
      eng: { role: "Looks into bugs customers report. Reproduces, then writes what's wrong.", askAccess: "mine" },
    },
    connections: [{ kind: "email", name: "Support email", fromAddress: "support@example.com" }],
    automations: [
      {
        role: "front",
        name: "Answer new mail",
        when: { _tag: "connection", connection: 0 },
        prompt:
          "Answer the customer. If it's a bug, hand a summary to the engineering Bot. If you can't help, leave it for a person.",
        target: "in-place",
      },
      {
        role: "front",
        name: "Tell the customer",
        when: { _tag: "event", event: "thread-closed" },
        prompt: "The Thread was closed. Tell the customer what was done, in one short message.",
        target: "in-place",
      },
    ],
  },
  {
    id: "sales",
    area: "customers",
    emoji: "💼",
    roles: ["sales"],
    needsRoom: true,
    bots: {
      sales: {
        role: "Answers leads from the website. Qualifies them and books a call.",
        gates: { promise: "always", sendOutside: "unsure" },
      },
    },
    connections: [{ kind: "web-chat", name: "Website chat" }],
    automations: [
      {
        role: "sales",
        name: "Answer leads",
        when: { _tag: "connection", connection: 0 },
        prompt: "Answer the visitor. Ask what they need and their team size. Never promise a price without approval.",
        target: "in-place",
      },
    ],
  },
  {
    id: "feedback",
    area: "customers",
    emoji: "💡",
    roles: ["front"],
    needsRoom: true,
    bots: { front: { role: "Sorts feedback: tags each request and counts repeats." } },
    connections: [{ kind: "webhook", name: "Feedback form" }],
    automations: [
      {
        role: "front",
        name: "Sort feedback",
        when: { _tag: "connection", connection: 0 },
        prompt: "Tag the request and say if we've heard it before.",
        target: "in-place",
      },
      {
        role: "front",
        name: "Weekly summary",
        when: { _tag: "weekly", days: [4], time: "16:00" },
        prompt: "Summarize this week's feedback: top requests and how often each came up.",
        target: "room",
        skipIfNothingNew: true,
      },
    ],
  },
  // ---- Team
  {
    id: "briefing",
    area: "team",
    emoji: "☀️",
    roles: ["assistant"],
    needsRoom: true,
    bots: { assistant: { role: "Writes the team's morning briefing." } },
    connections: [],
    automations: [
      {
        role: "assistant",
        name: "Morning briefing",
        when: { _tag: "weekly", days: WEEKDAYS, time: "09:00" },
        prompt: "Brief the team on what changed since yesterday: PRs, open Threads, today's plan.",
        target: "room",
      },
    ],
  },
  {
    id: "standup",
    area: "team",
    emoji: "🧍",
    roles: ["assistant"],
    needsRoom: true,
    bots: { assistant: { role: "Runs the daily standup and sums it up." } },
    connections: [],
    automations: [
      {
        role: "assistant",
        name: "Standup",
        when: { _tag: "weekly", days: WEEKDAYS, time: "09:30" },
        prompt: "Start today's standup: ask everyone what they did, what's next and what blocks them.",
        target: "room",
      },
      {
        role: "assistant",
        name: "Standup summary",
        when: { _tag: "weekly", days: WEEKDAYS, time: "11:00" },
        prompt: "Sum up today's standup answers in a short list. Name blockers first.",
        target: "room",
        skipIfNothingNew: true,
      },
    ],
  },
  {
    id: "code-crew",
    area: "team",
    emoji: "🛠️",
    roles: ["lead", "coder", "qa"],
    needsRoom: false,
    bots: {
      lead: { role: "Plans work and hands it out. Reports back in the Thread.", askAccess: "mine" },
      coder: {
        role: "Builds and fixes code. Hand me a task with a link. I push a branch, then mention QA.",
        askAccess: "mine",
      },
      qa: { role: "Runs tests and reviews diffs. Sends failures back to the coder.", askAccess: "mine" },
    },
    connections: [],
    automations: [],
  },
  {
    id: "on-call",
    area: "team",
    emoji: "🚨",
    roles: ["ops"],
    needsRoom: true,
    bots: {
      ops: { role: "Looks into alerts and pages a person when it's real.", gates: { outsideCode: "always" } },
    },
    connections: [{ kind: "webhook", name: "Alerts" }],
    automations: [
      {
        role: "ops",
        name: "Look into alerts",
        when: { _tag: "connection", connection: 0 },
        prompt: "Look into the alert. If it's real, mention the on-call person with what you found.",
        target: "in-place",
      },
    ],
  },
  // ---- Community
  {
    id: "welcome",
    area: "community",
    emoji: "👋",
    roles: ["greeter"],
    needsRoom: true,
    bots: { greeter: { role: "Welcomes new members and points them to the right rooms." } },
    connections: [],
    automations: [
      {
        role: "greeter",
        name: "Welcome",
        when: { _tag: "event", event: "member-joined" },
        prompt: "Welcome the new member by name and point them to the rooms to start in.",
        target: "room",
        thread: "fresh",
      },
    ],
  },
  {
    id: "faq",
    area: "community",
    emoji: "❓",
    roles: ["faq"],
    needsRoom: true,
    bots: { faq: { role: "Answers common questions from the docs. Leaves hard ones to the mods." } },
    connections: [{ kind: "telegram", name: "Telegram group" }],
    automations: [
      {
        role: "faq",
        name: "Answer questions",
        when: { _tag: "connection", connection: 0 },
        prompt: "Answer from the docs. If you aren't sure, say a mod will reply.",
        target: "in-place",
      },
      {
        role: "faq",
        name: "Nobody answered",
        when: { _tag: "event", event: "no-reply", idleMinutes: 60 },
        prompt: "This has had no reply for an hour. Answer it, or mention a mod.",
        target: "in-place",
      },
    ],
  },
  // ---- People
  {
    id: "hiring",
    area: "people",
    emoji: "🧑‍💼",
    roles: ["screener"],
    needsRoom: true,
    bots: {
      screener: { role: "Screens candidates who write in and suggests interview times.", gates: { promise: "always" } },
    },
    connections: [{ kind: "email", name: "Jobs email", fromAddress: "jobs@example.com" }],
    automations: [
      {
        role: "screener",
        name: "Screen candidates",
        when: { _tag: "connection", connection: 0 },
        prompt: "Thank the candidate, check the role they applied for, and suggest two interview times.",
        target: "in-place",
      },
    ],
  },
  {
    id: "onboarding",
    area: "people",
    emoji: "🎒",
    roles: ["greeter"],
    needsRoom: true,
    bots: { greeter: { role: "Walks new people through their first week." } },
    connections: [],
    automations: [
      {
        role: "greeter",
        name: "First day",
        when: { _tag: "event", event: "member-joined" },
        prompt: "Welcome them and share the first-week checklist.",
        target: "room",
      },
    ],
  },
  // ---- Personal
  {
    id: "morning",
    area: "personal",
    emoji: "⏰",
    roles: ["assistant"],
    needsRoom: false,
    bots: { assistant: { role: "My assistant." } },
    connections: [],
    automations: [
      {
        role: "assistant",
        name: "Morning brief",
        when: { _tag: "weekly", days: EVERY_DAY, time: "08:00" },
        prompt: "Brief me: what changed since yesterday, who waits on me, and today's plan.",
        target: "bot-chat",
      },
    ],
  },
  {
    id: "follow-ups",
    area: "personal",
    emoji: "🔁",
    roles: ["assistant"],
    needsRoom: false,
    bots: { assistant: { role: "My assistant. Follows up on what I ask.", initiative: "full" } },
    connections: [],
    automations: [
      {
        role: "assistant",
        name: "Check-in",
        when: { _tag: "check-in", minutes: 60 },
        prompt: "Look for mentions of me with no reply and promises I made. Speak only if something needs me.",
        target: "bot-chat",
        skipIfNothingNew: true,
        thread: "fresh",
      },
    ],
  },
]

export const templatesIn = (area: TemplateArea) => AGENT_TEMPLATES.filter((x) => x.area === area)
export const findTemplate = (id: string) => AGENT_TEMPLATES.find((x) => x.id === id)

// ---- Planning ---------------------------------------------------------------------------------------------------

export interface TemplateChoices {
  readonly groupId: string
  /** The room its connections and room posts land in (required when `needsRoom`). */
  readonly roomId: string | null
  /** That room's conversation, for `room` targets and Group events. */
  readonly conversationId: string | null
  /** The Bot picked for each role. */
  readonly bots: Partial<Record<TemplateRole, string>>
  readonly timeZone: string
}

/** A connectionId the planner doesn't know yet: the id `connections.save` returns for that connection. */
export const connectionRef = (index: number) => `$connection:${index}`

export type PlannedCall =
  | {
      readonly tag: "agents.updateBot"
      readonly payload: {
        readonly botId: string
        readonly initiative?: Initiative
        readonly role?: string
        readonly askAccess?: AskAccess
        readonly gates?: Gates
        readonly gatesFollowMode?: boolean
        readonly teamLimits?: TeamLimits
      }
    }
  | {
      readonly tag: "connections.save"
      readonly payload: { readonly groupId: string; readonly id: null; readonly draft: ConnectionDraft }
    }
  | {
      readonly tag: "automations.save"
      readonly payload: { readonly botId: string; readonly id: null; readonly draft: AutomationDraft }
    }

export class TemplateIncomplete extends Error {}

/** The roles a template still needs a Bot for, and whether a room is missing. */
export const missingChoices = (tpl: AgentTemplate, c: Pick<TemplateChoices, "bots" | "roomId">) => ({
  roles: tpl.roles.filter((r) => !c.bots[r]),
  room: tpl.needsRoom && !c.roomId,
})

const target = (t: TemplateTarget, c: TemplateChoices, own: () => AutomationTarget): AutomationTarget =>
  t === "room" && c.conversationId
    ? { _tag: "conversation", conversationId: c.conversationId as never }
    : t === "in-place"
      ? { _tag: "in-place" }
      : t === "quiet"
        ? { _tag: "quiet" }
        : own()

const trigger = (w: TemplateWhen, c: TemplateChoices): AutomationTrigger => {
  if (w._tag === "connection") return { _tag: "connection", connectionId: connectionRef(w.connection) as never }
  if (w._tag === "event")
    return {
      _tag: "event",
      event: w.event,
      groupId: c.groupId as never,
      roomId: (c.roomId ?? null) as never,
      ...(w.tag ? { tag: w.tag } : {}),
      ...(w.idleMinutes ? { idleMinutes: w.idleMinutes } : {}),
    }
  return w
}

/**
 * The RPC calls that apply a template, in order: Bot settings, then Connections, then automations (an automation
 * on a new connection names it with `connectionRef`). Throws TemplateIncomplete when a role or the room is missing.
 */
export const planTemplate = (
  tpl: AgentTemplate,
  c: TemplateChoices,
  currentGates: (botId: string) => Gates = () => DEFAULT_GATES,
  followsMode: (botId: string) => boolean = () => false,
  /** Where a Bot's automation posts when the template says "its own chat": a "group" Bot has none. */
  ownTarget: (botId: string) => AutomationTarget = () => ({ _tag: "bot-chat" }),
): ReadonlyArray<PlannedCall> => {
  const missing = missingChoices(tpl, c)
  if (missing.roles.length > 0 || missing.room) throw new TemplateIncomplete(tpl.id)
  const calls: Array<PlannedCall> = []
  for (const role of tpl.roles) {
    const s = tpl.bots[role]
    const botId = c.bots[role]!
    if (!s) continue
    calls.push({
      tag: "agents.updateBot",
      payload: {
        botId,
        role: s.role,
        ...(s.initiative ? { initiative: s.initiative } : {}),
        ...(s.askAccess ? { askAccess: s.askAccess } : {}),
        ...(s.gates
          ? {
              gates: { ...currentGates(botId), ...s.gates },
              // What a template says about promises or spending holds in every permission mode.
              gatesFollowMode: !s.gates.promise && !s.gates.spend && followsMode(botId),
            }
          : {}),
        ...(s.teamLimits ? { teamLimits: s.teamLimits } : {}),
      },
    })
  }
  for (const k of tpl.connections)
    calls.push({
      tag: "connections.save",
      payload: {
        groupId: c.groupId,
        id: null,
        draft: {
          kind: k.kind,
          name: k.name,
          roomId: c.roomId as never,
          enabled: true,
          ...(k.fromAddress ? { fromAddress: k.fromAddress } : {}),
        },
      },
    })
  for (const a of tpl.automations)
    calls.push({
      tag: "automations.save",
      payload: {
        botId: c.bots[a.role]!,
        id: null,
        draft: {
          name: a.name,
          enabled: true,
          when: trigger(a.when, c),
          prompt: a.prompt,
          target: target(a.target, c, () => ownTarget(c.bots[a.role]!)),
          activeHours: null,
          timeZone: c.timeZone,
          thread: a.thread ?? (a.when._tag === "check-in" ? "fresh" : "continue"),
          skipIfNothingNew: a.skipIfNothingNew ?? false,
        },
      },
    })
  return calls
}

/** What applying it will add, one line each, for the "will add …" list. */
export type PlanLine =
  | { readonly kind: "bot"; readonly botId: string; readonly role: string }
  | { readonly kind: "connection"; readonly connection: ConnectionKind; readonly name: string }
  | { readonly kind: "automation"; readonly botId: string; readonly name: string; readonly when: AutomationTrigger }

export const planLines = (plan: ReadonlyArray<PlannedCall>): ReadonlyArray<PlanLine> =>
  plan.map((p): PlanLine => {
    switch (p.tag) {
      case "agents.updateBot":
        return { kind: "bot", botId: p.payload.botId, role: p.payload.role ?? "" }
      case "connections.save":
        return { kind: "connection", connection: p.payload.draft.kind, name: p.payload.draft.name }
      case "automations.save":
        return { kind: "automation", botId: p.payload.botId, name: p.payload.draft.name, when: p.payload.draft.when }
    }
  })

/**
 * Makes the calls one after another, putting each new connection's id into the automations that name it. Stops at
 * the first failure (what was saved stays, and the person can edit it).
 */
export const runPlan = async (
  plan: ReadonlyArray<PlannedCall>,
  call: (tag: PlannedCall["tag"], payload: unknown) => Promise<unknown>,
): Promise<void> => {
  const ids: Array<string> = []
  for (const p of plan) {
    if (p.tag === "automations.save" && p.payload.draft.when._tag === "connection") {
      const ref = p.payload.draft.when.connectionId as string
      const at = ref.startsWith("$connection:") ? Number(ref.slice("$connection:".length)) : -1
      const connectionId = at >= 0 ? ids[at] : ref
      if (!connectionId) throw new Error(`No connection ${ref}`)
      await call(p.tag, { ...p.payload, draft: { ...p.payload.draft, when: { _tag: "connection", connectionId } } })
      continue
    }
    const out = await call(p.tag, p.payload)
    if (p.tag === "connections.save") ids.push((out as { id: string }).id)
  }
}

// ---- Words --------------------------------------------------------------------------------------------------

export const templateEn = {
  "tpl.area.customers": "Customers",
  "tpl.area.team": "Team",
  "tpl.area.community": "Community",
  "tpl.area.people": "People",
  "tpl.area.personal": "Personal",
  "tpl.support": "Support desk",
  "tpl.support.sub": "Email in, bugs to engineers",
  "tpl.sales": "Sales desk",
  "tpl.sales.sub": "Web chat leads, promises with approval",
  "tpl.feedback": "Feedback inbox",
  "tpl.feedback.sub": "Tag requests and count them",
  "tpl.briefing": "Daily briefing",
  "tpl.briefing.sub": "9:00 summary in a Room",
  "tpl.standup": "Standup",
  "tpl.standup.sub": "Asks, then sums up",
  "tpl.code-crew": "Code crew",
  "tpl.code-crew.sub": "Lead, Coder, QA",
  "tpl.on-call": "On-call",
  "tpl.on-call.sub": "Alerts in, look into it, page a person",
  "tpl.welcome": "Welcome members",
  "tpl.welcome.sub": "Greet and onboard",
  "tpl.faq": "FAQ + mods",
  "tpl.faq.sub": "Answer, flag hard cases",
  "tpl.hiring": "Hiring",
  "tpl.hiring.sub": "Screen and schedule",
  "tpl.onboarding": "Onboarding",
  "tpl.onboarding.sub": "First week, step by step",
  "tpl.morning": "Morning brief",
  "tpl.morning.sub": "8:00 in your Bot chat",
  "tpl.follow-ups": "Follow-ups",
  "tpl.follow-ups.sub": "Hourly check-in, quiet by default",
  "tpl.role.front": "Front desk",
  "tpl.role.eng": "Engineer",
  "tpl.role.sales": "Sales",
  "tpl.role.lead": "Lead",
  "tpl.role.coder": "Coder",
  "tpl.role.qa": "QA",
  "tpl.role.ops": "On-call",
  "tpl.role.faq": "FAQ",
  "tpl.role.greeter": "Greeter",
  "tpl.role.screener": "Screener",
  "tpl.role.assistant": "Assistant",
} as const

export const templateAr: Translation<typeof templateEn> = {
  "tpl.area.customers": "العملاء",
  "tpl.area.team": "الفريق",
  "tpl.area.community": "المجتمع",
  "tpl.area.people": "الأشخاص",
  "tpl.area.personal": "شخصي",
  "tpl.support": "مكتب الدعم",
  "tpl.support.sub": "بريد وارد، والأخطاء للمهندسين",
  "tpl.sales": "مكتب المبيعات",
  "tpl.sales.sub": "عملاء من محادثة الموقع، والوعود بموافقة",
  "tpl.feedback": "صندوق الآراء",
  "tpl.feedback.sub": "وسم الطلبات وعدّها",
  "tpl.briefing": "الملخص اليومي",
  "tpl.briefing.sub": "ملخص الساعة 9:00 في غرفة",
  "tpl.standup": "الاجتماع اليومي",
  "tpl.standup.sub": "يسأل ثم يلخص",
  "tpl.code-crew": "فريق البرمجة",
  "tpl.code-crew.sub": "قائد ومبرمج ومختبر",
  "tpl.on-call": "المناوبة",
  "tpl.on-call.sub": "تنبيهات، فحص، ثم استدعاء شخص",
  "tpl.welcome": "ترحيب بالأعضاء",
  "tpl.welcome.sub": "ترحيب وتعريف",
  "tpl.faq": "أسئلة شائعة ومشرفون",
  "tpl.faq.sub": "يجيب ويُحيل الصعب",
  "tpl.hiring": "التوظيف",
  "tpl.hiring.sub": "فرز ومواعيد",
  "tpl.onboarding": "التهيئة",
  "tpl.onboarding.sub": "الأسبوع الأول خطوة بخطوة",
  "tpl.morning": "ملخص الصباح",
  "tpl.morning.sub": "الساعة 8:00 في محادثة البوت",
  "tpl.follow-ups": "المتابعات",
  "tpl.follow-ups.sub": "تفقّد كل ساعة، صامت افتراضيًا",
  "tpl.role.front": "الاستقبال",
  "tpl.role.eng": "مهندس",
  "tpl.role.sales": "مبيعات",
  "tpl.role.lead": "قائد",
  "tpl.role.coder": "مبرمج",
  "tpl.role.qa": "مختبر",
  "tpl.role.ops": "مناوب",
  "tpl.role.faq": "أسئلة شائعة",
  "tpl.role.greeter": "مرحِّب",
  "tpl.role.screener": "فارز",
  "tpl.role.assistant": "مساعد",
}

const tTpl = makeT(templateEn, templateAr)
export const templateName = (tpl: AgentTemplate) => tTpl(`tpl.${tpl.id}` as keyof typeof templateEn)
export const templateSub = (tpl: AgentTemplate) => tTpl(`tpl.${tpl.id}.sub` as keyof typeof templateEn)
export const templateAreaName = (a: TemplateArea) => tTpl(`tpl.area.${a}`)
export const templateRoleName = (r: TemplateRole) => tTpl(`tpl.role.${r}`)

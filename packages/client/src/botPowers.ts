// What a Bot gets before it is made or added, in plain sentences (specs/bot-consent/SPEC.md §2). Pure: the screens that
// confirm it show them above their button.
import {
  type AiCompany,
  type Bot,
  type BotTemplatePackage,
  DEFAULT_LEVEL_CAPS,
  EVERYONE_DEFAULT,
  stricterMode,
  type T3Model,
  type Permission,
  type RuntimeMode,
  type UseAccess,
} from "@nawah/contracts"
import { companyWords } from "./consent.ts"
import { apartName, tConsent } from "./consentWords.ts"
import { modesHere, modeThatRuns } from "./botModel.ts"
import { tClient } from "./messages.ts"
import type { Store } from "./store.ts"

export type PowerIcon =
  | "folder"
  | "terminal"
  | "bookmark"
  | "link"
  | "clock"
  | "globe"
  | "eye"
  | "edit"
  | "users"
  | "shield"
  | "chat"

export interface Power {
  readonly icon: PowerIcon
  readonly text: string
  /** It is worth a second look: it may do much without asking. */
  readonly strong?: true
}

const list = (names: ReadonlyArray<string>) => names.join(tConsent("gets.comma"))

/** What a template brings beyond a plain Bot. */
type Brings = Pick<BotTemplatePackage, "skills" | "connect" | "automations">

/** What comes with a template; one sentence that says so when it is nothing. */
export const templatePowers = ({ skills, connect, automations }: Brings): ReadonlyArray<Power> => {
  const out: Array<Power> = []
  if (skills.length > 0)
    out.push({
      icon: "bookmark",
      text: tConsent("gets.skills", { count: skills.length, names: list(skills.map((s) => apartName(s.name))) }),
    })
  if (connect.length > 0)
    out.push({ icon: "link", text: tConsent("gets.connect", { names: list(connect.map((c) => apartName(c.name))) }) })
  if (automations.length > 0) out.push({ icon: "clock", text: tConsent("gets.tasks", { count: automations.length }) })
  return out.length > 0 ? out : [{ icon: "shield", text: tConsent("gets.nothing") }]
}

/** `mode` null: chosen later. `project`: its name, "" while it isn't picked; null: a folder of the Bot's own. */
export const computerPowers = (bot: {
  readonly mode: RuntimeMode | null
  readonly project: string | null
  readonly company: AiCompany | null
  readonly brings: Brings | null
}): ReadonlyArray<Power> => [
  {
    icon: "folder",
    text:
      bot.project === null
        ? tConsent("gets.folder.own")
        : bot.project === ""
          ? tConsent("gets.folder.projectAny")
          : tConsent("gets.folder.project", { project: apartName(bot.project) }),
  },
  bot.mode === null
    ? { icon: "terminal", text: tConsent("gets.modeLater") }
    : {
        icon: "terminal",
        text: tConsent(`gets.mode.${bot.mode}`),
        ...(bot.mode === "full-access" ? { strong: true as const } : {}),
      },
  { icon: "globe", text: tConsent("gets.ai", { company: companyWords(bot.company, "", true) }) },
  ...(bot.brings ? templatePowers(bot.brings) : []),
]

/** Rights over the Group itself or other people's things, by how much they reach. */
const MANAGES = [
  "Administrator",
  "ManageGroup",
  "ManageRoles",
  "ManageRooms",
  "RemoveMembers",
  "BanMembers",
  "ManageBots",
  "ManageMessages",
  "ManageThreads",
  "PinMessages",
  "ManageStickers",
  "MentionEveryone",
  "CreateInvites",
] as const satisfies ReadonlyArray<Permission>

/**
 * What it gets in a Group as it joins: what `@everyone` may do there, since it comes without a role. `everyone` null: not
 * loaded, the usual rights.
 */
export const groupPowers = (bot: {
  readonly everyone: ReadonlyArray<string> | null
  readonly useAccess: UseAccess
  /** What it runs in when others ask. */
  readonly others: RuntimeMode
}): ReadonlyArray<Power> => {
  const may = new Set(bot.everyone ?? (EVERYONE_DEFAULT as ReadonlyArray<string>))
  const has = (flag: Permission) => may.has("Administrator") || may.has(flag)
  const manages = may.has("Administrator") ? (["Administrator"] as const) : MANAGES.filter((flag) => may.has(flag))
  return [
    { icon: "eye", text: tConsent("gets.g.read") },
    { icon: "edit", text: tConsent(has("SendMessages") || has("SendInThreads") ? "gets.g.write" : "gets.g.quiet") },
    { icon: "users", text: tConsent("gets.g.people") },
    manages.length === 0
      ? { icon: "shield", text: tConsent("gets.g.manageNone") }
      : {
          icon: "shield",
          text: tConsent("gets.g.manage", { what: list(manages.map((flag) => tClient(`perm.flag.${flag}`))) }),
          ...(manages.some((flag) => flag !== "CreateInvites") ? { strong: true as const } : {}),
        },
    { icon: "chat", text: tConsent(`gets.g.use.${bot.useAccess}`) },
    ...(bot.useAccess === "owner"
      ? []
      : [
          {
            icon: "terminal" as const,
            text: tConsent(`gets.g.others.${bot.others}`),
            ...(bot.others === "full-access" ? { strong: true as const } : {}),
          },
        ]),
  ]
}

/** A Bot that is made already, on its computer. */
export const powersOf = (bot: Bot, mode: RuntimeMode): ReadonlyArray<Power> =>
  computerPowers({
    mode,
    project: bot.ownFolder ? null : bot.t3ProjectName,
    company: bot.aiCompany,
    brings: null,
  })

/** What `@everyone` may do in a Group; null while its roles aren't loaded. */
export const everyoneRights = (store: Store, groupId: string): ReadonlyArray<string> | null =>
  store.roles[groupId]?.find((r) => r.everyone)?.permissions ?? null

/** What a new Bot, with the usual caps, runs in when a member asks it. */
export const modeForOthers = (store: Store, mode: RuntimeMode, model: T3Model | undefined): RuntimeMode =>
  modeThatRuns(store, stricterMode(mode, DEFAULT_LEVEL_CAPS.user.runtimeMode ?? mode), model, "others")

/** What one of my Bots gets in a Group as I add it: there first, then on my computer when others ask it. */
export const joinPowers = (store: Store, bot: Bot, groupId: string): ReadonlyArray<Power> =>
  groupPowers({
    everyone: everyoneRights(store, groupId),
    useAccess: bot.useAccess,
    others: modesHere(store, bot, null).others,
  })

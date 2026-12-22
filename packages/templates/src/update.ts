import type {
  Automation,
  Bot,
  BotTemplatePackage,
  TemplateAutomation,
  TemplateSkill,
  TemplateSkillChange,
  TemplateTextChange,
  TemplateUpdate,
} from "@nawah/contracts"
import { digestPackage } from "./digest.ts"

const same = (a: unknown, b: unknown) => digestPackage(a) === digestPackage(b)
type Planned = Pick<Automation, "id" | "name" | "prompt" | "when">

/** An automation an update changes, with the Bot's own one it replaces (`mine`). */
export type AutomationChange<A> = TemplateUpdate["automations"][number] & { readonly mine: A | undefined }

export interface TemplateChanges<A> extends Omit<TemplateUpdate, "template" | "automations"> {
  readonly automations: ReadonlyArray<AutomationChange<A>>
}

const skillChanges = (
  from: ReadonlyArray<TemplateSkill>,
  to: ReadonlyArray<TemplateSkill>,
  now: ReadonlyArray<TemplateSkill>,
): ReadonlyArray<TemplateSkillChange> => {
  const named = (all: ReadonlyArray<TemplateSkill>, name: string) => all.find((skill) => skill.name === name)
  return [...new Set([...from, ...to].map((skill) => skill.name))].sort().flatMap((name) => {
    const [old, next, mine] = [named(from, name), named(to, name), named(now, name)]
    if (same(old, next) || same(mine, next)) return []
    const text = (skill: TemplateSkill | undefined, path: string) =>
      skill?.files.find((file) => file.path === path)?.text ?? null
    const paths = [...new Set([...(old?.files ?? []), ...(next?.files ?? [])].map((file) => file.path))].sort()
    const files = paths
      .map((path) => ({ path, from: text(old, path), to: text(next, path) }))
      .filter((file) => file.from !== file.to)
    const change = old === undefined ? "added" : next === undefined ? "removed" : "changed"
    return [{ name, change, edited: !same(mine, old), files }]
  })
}

/** Automations by name; of two with one name, the first goes with the first. */
const byName = (all: ReadonlyArray<TemplateAutomation>) => {
  const seen = new Map<string, number>()
  return new Map(
    all.map((automation) => {
      const n = seen.get(automation.name) ?? 0
      seen.set(automation.name, n + 1)
      return [`${n} ${automation.name}`, automation] as const
    }),
  )
}

const automationChanges = <A extends Planned>(
  from: ReadonlyArray<TemplateAutomation>,
  to: ReadonlyArray<TemplateAutomation>,
  now: ReadonlyArray<A>,
): ReadonlyArray<AutomationChange<A>> => {
  const [old, next] = [byName(from), byName(to)]
  const untouched = (automation: TemplateAutomation) =>
    now.find((a) => a.name === automation.name && a.prompt === automation.prompt && same(a.when, automation.when))
  return [...new Set([...old.keys(), ...next.keys()])].flatMap((key): ReadonlyArray<AutomationChange<A>> => {
    const [before, after] = [old.get(key), next.get(key)]
    if (same(before, after) || (after !== undefined && untouched(after))) return []
    const mine = before === undefined ? undefined : untouched(before)
    const change = before === undefined ? "added" : after === undefined ? "removed" : "changed"
    return [{ change, automation: (after ?? before)!, edited: before !== undefined && mine === undefined, mine }]
  })
}

/**
 * What a newer version changes for a Bot: `from` is the version it was made from or last updated to, and what the Bot has
 * now tells the owner's own edits apart. null: nothing in it would change this Bot.
 */
export const templateChanges = <A extends Planned>(
  bot: Pick<Bot, "displayName" | "soul" | "instructions" | "chatMode">,
  has: { readonly skills: ReadonlyArray<TemplateSkill>; readonly automations: ReadonlyArray<A> },
  from: BotTemplatePackage,
  to: BotTemplatePackage,
): TemplateChanges<A> | null => {
  const text = (field: TemplateTextChange["field"], now: string, before = from[field]) =>
    from[field] === to[field] || to[field] === null || to[field] === now
      ? []
      : [{ field, from: from[field], to: to[field], now, edited: now !== before }]
  const changes = {
    texts: [
      ...text("name", bot.displayName),
      ...text("soul", bot.soul),
      ...text("instructions", bot.instructions),
      ...text("chatMode", bot.chatMode, from.chatMode ?? "threads"),
    ],
    photo: to.photo !== null && !same(from.photo, to.photo),
    skills: skillChanges(from.skills, to.skills, has.skills),
    automations: automationChanges(from.automations, to.automations, has.automations),
    connect: same(from.connect, to.connect) ? null : to.connect,
  }
  const nothing =
    changes.texts.length + changes.skills.length + changes.automations.length === 0 &&
    !changes.photo &&
    changes.connect === null
  return nothing ? null : changes
}

/** The Bot's skills after it took the changes to the named ones. */
export const takeSkills = (
  has: ReadonlyArray<TemplateSkill>,
  to: BotTemplatePackage,
  taken: ReadonlyArray<string>,
): ReadonlyArray<TemplateSkill> =>
  [
    ...has.filter((skill) => !taken.includes(skill.name)),
    ...to.skills.filter((skill) => taken.includes(skill.name)),
  ].sort((a, b) => (a.name < b.name ? -1 : 1))

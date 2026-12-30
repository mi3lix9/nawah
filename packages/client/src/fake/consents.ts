// ConsentRpcs in the fake: my answers, and the server's refusal when I write to a Bot I haven't allowed.
import { type AiCompany, aiCompanyOf, type Bot, type Consent, type ConsentTarget, FAILURES } from "@nawah/contracts"
import { FakeError, type FakeDb } from "./db.ts"

/** What a Bot says of itself, by its model and its owner. */
export const consentFields = (db: FakeDb, bot: Pick<Bot, "model" | "ownerId" | "connectorId">) => ({
  ownerName: db.people.get(bot.ownerId)?.displayName ?? "",
  aiCompany: aiCompanyOf(
    bot.model,
    db.connectors.some((c) => c.id === bot.connectorId)
      ? (db.models(bot.connectorId).find((m) => m.selection.instanceId === bot.model?.instanceId)?.provider ?? null)
      : null,
    bot.ownerId,
  ),
})

export class FakeConsents {
  private rows: Array<{ target: ConsentTarget; company: AiCompany; allowed: boolean; decidedAt: number }> = []
  constructor(private readonly db: FakeDb) {}

  private same = (a: ConsentTarget, b: ConsentTarget) =>
    (a._tag === "bot" ? a.botId : a.groupId) === (b._tag === "bot" ? b.botId : b.groupId)

  /** Someone else's Bots the target stands for. */
  private bots(target: ConsentTarget): ReadonlyArray<Bot> {
    const all = [...this.db.bots.values()].filter((b) => b.ownerId !== this.db.meId)
    if (target._tag === "bot") return all.filter((b) => b.id === target.botId)
    return all.filter((b) =>
      this.db.members.some((m) => m.groupId === target.groupId && m.memberId === (b.id as string)),
    )
  }

  list(): Array<Consent> {
    return this.rows
      .map(({ target, company, allowed, decidedAt }) => ({
        target,
        company,
        allowed,
        decidedAt,
        name:
          target._tag === "bot"
            ? (this.db.bots.get(target.botId)?.displayName ?? "")
            : (this.db.groups.get(target.groupId)?.name ?? ""),
        ownerName:
          (target._tag === "bot"
            ? this.db.bots.get(target.botId)?.ownerName
            : this.db.people.get(company.key.replace(/^owner:/, ""))?.displayName) ?? "",
      }))
      .sort((a, b) => b.decidedAt - a.decidedAt)
  }

  set(target: ConsentTarget, companies: ReadonlyArray<string>, allow: boolean): Array<Consent> {
    const there = this.bots(target).map((b) => b.aiCompany!)
    let answered = 0
    for (const key of new Set(companies)) {
      const known = this.rows.find((r) => this.same(r.target, target) && r.company.key === key)
      const company = there.find((c) => c.key === key) ?? (allow ? undefined : known?.company)
      if (!company) continue
      answered++
      if (known) Object.assign(known, { allowed: allow, decidedAt: this.db.now() })
      else this.rows.push({ target, company, allowed: allow, decidedAt: this.db.now() })
    }
    if (answered === 0) throw new FakeError("Conflict", FAILURES["bot-consent-changed"], "bot-consent-changed")
    return this.list()
  }

  allowGroup(groupId: string) {
    const target = { _tag: "group", groupId } as ConsentTarget
    const companies = this.bots(target).map((b) => b.aiCompany!.key)
    if (companies.length > 0) this.set(target, companies, true)
  }

  /** Whether I let this Bot have what I write in this conversation. */
  mayRead(botId: string, groupId: string | null): boolean {
    const bot = this.db.bots.get(botId)
    if (!bot || bot.ownerId === this.db.meId) return true
    const member = groupId !== null && this.db.members.some((m) => m.groupId === groupId && m.memberId === botId)
    const target = (member ? { _tag: "group", groupId } : { _tag: "bot", botId }) as ConsentTarget
    return this.rows.some((r) => r.allowed && this.same(r.target, target) && r.company.key === bot.aiCompany?.key)
  }

  /** Like the server: nothing is stored. */
  require(botIds: ReadonlyArray<string>, groupId: string | null) {
    if (!botIds.every((id) => this.mayRead(id, groupId)))
      throw new FakeError("Forbidden", FAILURES["bot-consent"], "bot-consent")
  }
}

// ReportRpcs in the fake: a few reports to answer, my own, a suspension and a ban. As on the server, without its limits.
import {
  APPEAL_ANSWER_MS,
  APPEAL_WINDOW_MS,
  contentSummary,
  type Decision,
  type DecisionAction,
  type DecisionId,
  EARLIER_MESSAGES,
  FAILURES,
  type FailureCode,
  Forbidden,
  type GroupReport,
  known,
  type Message,
  type MyDecision,
  type Person,
  type PersonRecord,
  type ReportCase,
  type ReportCaseId,
  type ReportDetail,
  type ReportedItem,
  type ReportEntry,
  type ReportPreview,
  type ReportReason,
  type ReportStatus,
  type ReportTarget,
  type ReportWho,
  type Standing,
  type SuspendDays,
} from "@nawah/contracts"
import { READING } from "@nawah/contracts/suspendedCalls"
import { Effect } from "effect"
import type { Call } from "../NawahClient.ts"
import { FakeError, type FakeDb } from "./db.ts"

const HOUR = 3_600_000
const DAY = 24 * HOUR
const id = <T extends string>(s: string) => s as T
const no = (code: FailureCode, tag: "Forbidden" | "Conflict" = "Forbidden") => new FakeError(tag, FAILURES[code], code)

interface Case {
  readonly target: ReportTarget
  readonly subjectId: string | null
  readonly groupId: string | null
  readonly item: ReportedItem
  readonly earlier: ReadonlyArray<ReportedItem>
  readonly entries: Array<ReportEntry>
  readonly decisions: Array<Decision>
  readonly openedAt: number
  closedAt: number | null
  child: boolean
  hidden: boolean
  keep: boolean
  groupDone: boolean
  /** To bring it back. */
  message: Message | null
}

const BLANK = {
  by: null,
  name: null,
  about: null,
  words: "",
  page: null,
  files: [],
  photo: false,
  place: null,
  at: null,
} satisfies Partial<ReportedItem>

export class FakeReports {
  private readonly cases = new Map<string, Case>()
  private readonly trustedIds = new Set<string>()
  private readonly standings = new Map<string, Standing>()
  private readonly stickers = new Set<string>()
  private about: Array<MyDecision> = []
  /** What someone who signs in as banned@… reads. */
  ban: MyDecision | null = null
  private readonly listeners = new Set<() => void>()

  constructor(private readonly db: FakeDb) {}

  listen(f: () => void) {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }
  private changed() {
    for (const f of this.listeners) f()
  }

  /** As the server: a suspended person only reads. */
  guard(call: Call): Call {
    return ((tag: string, payload: never) =>
      Effect.suspend(() =>
        this.mySuspension() && !READING.has(tag)
          ? Effect.fail(new Forbidden(known("suspended")))
          : (call as (t: string, p: never) => ReturnType<Call>)(tag, payload),
      )) as Call
  }
  private mySuspension(): Standing | null {
    const s = this.standings.get(this.db.meId)
    return s && (s.until ?? 0) > this.db.now() ? s : null
  }

  private get owner() {
    return this.db.myServer().owner
  }
  private requireOwner() {
    if (!this.owner) throw no("report-not-yours")
  }

  private who(whoId: string | null): ReportWho | null {
    if (whoId === null) return null
    const a = this.db.people.get(whoId) ?? this.db.bots.get(whoId)
    if (a) return { id: a.id, name: a.displayName, handle: a.handle }
    const ch = this.db.channels.channels.get(whoId)
    return ch ? { id: ch.id, name: ch.name, handle: ch.handle } : null
  }

  status(): ReportStatus {
    const all = [...this.cases.values()]
    return {
      open: this.db.options.reports !== "none",
      owner: this.owner,
      reviewer: this.owner,
      waiting: this.owner ? all.filter((c) => this.waits(c)).length : 0,
      standing: this.mySuspension(),
      stickers: [...this.stickers] as never,
    }
  }

  // ---- reporting ---------------------------------------------------------------------------------------

  private placeOf(conversationId: string): string | null {
    const room = [...this.db.rooms.values()].find((r) => r.conversationId === conversationId)
    if (room) return [this.db.groups.get(room.groupId)?.name, room.name].filter(Boolean).join(" · ")
    return this.db.channels.byConversation(conversationId)?.name ?? null
  }

  private messageItem(m: Message, whole: boolean): ReportedItem {
    const channel = m.threadRootId === null ? this.db.channels.byConversation(m.conversationId) : null
    const { content } = m
    const words =
      m.kind === "bot-html"
        ? (m.ref ?? "")
        : content?._tag === "poll"
          ? [content.poll.question, ...content.poll.options.map((o) => `• ${o.text}`)].join("\n")
          : content && !(whole && content._tag === "media")
            ? contentSummary(content, m.body)
            : m.body
    return {
      ...BLANK,
      kind: "message",
      id: m.id,
      by: this.who(channel && !channel.signPosts ? channel.id : m.authorId),
      words,
      page: whole && m.kind === "bot-html" ? m.body : null,
      files: whole && content?._tag === "media" ? content.items : [],
      place: this.placeOf(m.conversationId),
      at: m.createdAt,
    }
  }

  private look(target: ReportTarget): Omit<Case, "entries" | "decisions" | "openedAt" | "closedAt" | "child"> {
    const plain = { target, groupId: null, earlier: [], message: null, hidden: false, keep: false, groupDone: false }
    const gone = new FakeError("NotFound", target.kind)
    switch (target.kind) {
      case "message": {
        const m = this.db.find(target.id)
        if (!m || m.deletedAt !== null) throw gone
        const bot = this.db.bots.get(m.authorId)
        const inChannel = this.db.channels.byConversation(m.conversationId) !== null
        const before = (this.db.messages.get(m.conversationId) ?? []).filter(
          (x) =>
            x.seq < m.seq &&
            x.deletedAt === null &&
            ["text", "bot-reply", "bot-html"].includes(x.kind) &&
            !this.db.hidden.has(x.id) &&
            (m.threadRootId === null
              ? !inChannel && x.threadRootId === null
              : x.threadRootId === m.threadRootId || x.id === m.threadRootId),
        )
        return {
          ...plain,
          subjectId: bot ? bot.ownerId : m.authorId,
          groupId: [...this.db.rooms.values()].find((r) => r.conversationId === m.conversationId)?.groupId ?? null,
          item: this.messageItem(m, true),
          earlier: before.slice(-EARLIER_MESSAGES).map((x) => this.messageItem(x, false)),
          message: m,
        }
      }
      case "person":
      case "bot": {
        const a = this.who(target.id)
        if (!a) throw gone
        const photo = (this.db.people.get(target.id) ?? this.db.bots.get(target.id))?.photoUpdatedAt != null
        return {
          ...plain,
          subjectId: this.db.bots.get(target.id)?.ownerId ?? target.id,
          item: { ...BLANK, ...target, name: a.name, about: `@${a.handle}`, photo },
        }
      }
      case "group": {
        const g = this.db.groups.get(target.id)
        if (!g) throw gone
        return {
          ...plain,
          subjectId: g.ownerId,
          item: { ...BLANK, ...target, name: g.name, photo: g.photoUpdatedAt !== null },
        }
      }
      case "channel": {
        const ch = this.db.channels.get(target.id)
        const owner = [...(this.db.channels.members.get(ch.id) ?? [])].find(([, m]) => m.role === "owner")?.[0] ?? null
        return {
          ...plain,
          subjectId: owner,
          item: {
            ...BLANK,
            ...target,
            name: ch.name,
            about: [ch.handle && `@${ch.handle}`, ch.about].filter(Boolean).join("\n"),
            photo: ch.photoUpdatedAt !== null,
          },
        }
      }
      case "story": {
        const s = this.db.storyBook.stored.get(target.id)?.story
        if (!s) throw gone
        return {
          ...plain,
          subjectId: s.authorId,
          item: {
            ...BLANK,
            ...target,
            by: this.who(s.authorId),
            words: [s.content._tag === "text" ? s.content.text : "", s.caption].filter(Boolean).join("\n"),
            files: s.content._tag === "media" ? [s.content.media] : [],
            at: s.createdAt,
          },
        }
      }
      case "sticker": {
        const pack = this.db.stickers.library.packs.find((p) => p.stickers.some((s) => s.id === target.id))
        const s = pack?.stickers.find((x) => x.id === target.id)
        return {
          ...plain,
          subjectId: pack?.owner._tag === "Person" ? pack.owner.personId : null,
          item: {
            ...BLANK,
            ...target,
            name: s?.name ?? null,
            words: s?.tags.join(" ") ?? "",
            place: pack?.name ?? null,
          },
        }
      }
    }
  }

  preview(target: ReportTarget): ReportPreview {
    if (!this.status().open) throw no("reports-closed")
    const { item, earlier, subjectId } = this.look(target)
    if (subjectId === this.db.meId) throw no("report-own")
    return { item, earlier }
  }

  send(target: ReportTarget, reason: ReportReason, note: string, earlier: boolean) {
    this.preview(target)
    const found = this.look(target)
    const had = [...this.cases.values()].find(
      (c) => c.closedAt === null && c.target.kind === target.kind && c.target.id === target.id,
    )
    if (had?.entries.some((e) => e.reporter?.id === this.db.meId)) throw no("report-open", "Conflict")
    const entry: ReportEntry = { reporter: this.who(this.db.meId), reason, note, at: this.db.now() }
    if (had) had.entries.push(entry)
    else this.add({ ...found, earlier: earlier ? found.earlier : [] }, [entry])
    if (target.kind === "message") this.db.hideNow([this.db.find(target.id)!])
    if (target.kind === "story") this.db.storyBook.report(target.id)
    if (target.kind === "sticker") this.stickers.add(target.id)
    if (this.owner) this.notice("report-new")
    this.changed()
  }

  private add(found: ReturnType<FakeReports["look"]>, entries: Array<ReportEntry>, at = this.db.now()): string {
    const caseId = this.db.nextId("rp")
    const child = entries.some((e) => e.reason === "child")
    this.cases.set(caseId, {
      ...found,
      entries,
      decisions: [],
      openedAt: at,
      closedAt: null,
      child,
      hidden: child && ["message", "story", "sticker"].includes(found.target.kind),
    })
    return caseId
  }

  private notice(notice: Parameters<FakeDb["addInbox"]>[0]["notice"], caseId?: string) {
    this.db.addInbox({
      kind: "mention",
      actorId: this.db.meId,
      ...(notice ? { notice } : {}),
      ...(caseId ? { caseId } : {}),
    })
  }

  // ---- about me ----------------------------------------------------------------------------------------

  mine() {
    return this.about
  }

  private appealed(d: MyDecision, text: string): MyDecision {
    if (d.appealUntil === null) throw no("appeal-over")
    const at = this.db.now()
    return {
      ...d,
      appealUntil: null,
      appeal: { text, at, dueAt: at + APPEAL_ANSWER_MS, accepted: null, reply: null, answeredAt: null },
    }
  }
  appeal(decisionId: string, text: string): MyDecision {
    const d = this.about.find((x) => x.id === decisionId)
    if (!d) throw new FakeError("NotFound", "decision")
    const next = this.appealed(d, text)
    this.about = this.about.map((x) => (x.id === decisionId ? next : x))
    this.changed()
    return next
  }
  appealBan(text: string) {
    if (this.ban) this.ban = this.appealed(this.ban, text)
    return this.ban
  }

  // ---- the Reports screen ------------------------------------------------------------------------------

  private waits(c: Case) {
    return c.closedAt === null || c.decisions.some((d) => d.appeal && d.appeal.answeredAt === null)
  }

  private row(caseId: string, c: Case): ReportCase {
    const waiting = c.decisions.find((d) => d.appeal && d.appeal.answeredAt === null)
    return {
      id: id(caseId),
      kind: c.target.kind,
      excerpt: (c.item.name ?? c.item.words).replace(/\s+/g, " ").slice(0, 100),
      subject: this.who(c.subjectId),
      place: c.item.place,
      child: c.child,
      reasons: [...new Set(c.entries.map((e) => e.reason))],
      reports: c.entries.length,
      openedAt: c.openedAt,
      closedAt: c.closedAt,
      hidden: c.hidden,
      outcome: c.decisions[0]?.action ?? null,
      appealDueAt: waiting?.appeal?.dueAt ?? null,
      canDecide: true,
      keep: c.keep,
    }
  }

  list(closed: boolean, offset: number): Array<ReportCase> {
    this.requireOwner()
    return [...this.cases]
      .filter(([, c]) => this.waits(c) !== closed)
      .sort(([, a], [, b]) =>
        closed ? b.closedAt! - a.closedAt! : Number(b.child) - Number(a.child) || a.openedAt - b.openedAt,
      )
      .slice(offset, offset + 50)
      .map(([caseId, c]) => this.row(caseId, c))
  }

  private case(caseId: string): Case {
    this.requireOwner()
    const c = this.cases.get(caseId)
    if (!c) throw new FakeError("NotFound", "report")
    return c
  }

  get(caseId: string): ReportDetail {
    const c = this.case(caseId)
    return {
      case: this.row(caseId, c),
      versions: [c.item],
      earlier: c.earlier,
      // Copies, as an answer from a server is: a screen compares them.
      entries: [...c.entries],
      decisions: [...c.decisions],
      past: [...this.cases.values()]
        .filter((x) => x !== c && x.subjectId !== null && x.subjectId === c.subjectId)
        .flatMap((x) => x.decisions.filter((d) => d.action !== "dismiss")),
      standing: c.subjectId ? (this.standings.get(c.subjectId) ?? null) : null,
      authority: this.db.options.policies?.authority ?? null,
    }
  }

  private decision(c: Case, action: DecisionAction, reason: string, days: number | null, moderator = false): Decision {
    const at = this.db.now()
    const d: Decision = {
      id: id(this.db.nextId("dc")),
      action,
      kind: c.target.kind,
      reason,
      days,
      until: days === null ? null : at + days * DAY,
      by: this.who(this.db.meId),
      moderator,
      at,
      neutral: c.child,
      appeal: null,
      undone: false,
    }
    c.decisions.unshift(d)
    return d
  }

  private removeItem(c: Case) {
    if (c.target.kind === "message" && this.db.find(c.target.id)?.deletedAt === null) this.db.eraseMessage(c.target.id)
    if (c.target.kind === "story") this.db.storyBook.report(c.target.id)
  }

  decide(
    caseId: string,
    what: {
      readonly action: DecisionAction
      readonly reason: string
      readonly days: SuspendDays | null
      readonly deleteItem: boolean
      readonly madeUp: boolean
    },
  ): ReportDetail {
    const c = this.case(caseId)
    if (c.closedAt !== null) throw no("report-closed", "Conflict")
    if (what.action !== "dismiss" && what.reason.trim() === "") throw no("report-needs-reason")
    const { action } = what
    const d = this.decision(c, action, what.reason, action === "suspend" ? what.days : null)
    c.closedAt = d.at
    c.hidden = false
    if (action === "delete" || what.deleteItem) this.removeItem(c)
    if ((action === "suspend" || action === "ban") && c.subjectId)
      this.standings.set(c.subjectId, {
        kind: action === "ban" ? "banned" : "suspended",
        until: d.until,
        decisionId: d.id,
      })
    if (action === "close" && c.target.kind === "group") this.db.groupLife.park(c.target.id)
    if (action === "close" && c.target.kind === "channel") this.db.channels.close(c.target.id)
    if (c.entries.some((e) => e.reporter?.id === this.db.meId))
      this.notice(action === "dismiss" ? "report-dismissed" : "report-acted")
    this.changed()
    return this.get(caseId)
  }

  keep(caseId: string, keep: boolean) {
    this.case(caseId).keep = keep
    return this.get(caseId)
  }

  answerAppeal(decisionId: string, accept: boolean, reply: string): ReportDetail {
    this.requireOwner()
    for (const [caseId, c] of this.cases) {
      const at = c.decisions.findIndex((d) => d.id === decisionId)
      const d = c.decisions[at]
      if (!d?.appeal) continue
      if (d.appeal.answeredAt !== null) throw no("report-closed", "Conflict")
      c.decisions[at] = {
        ...d,
        undone: accept,
        appeal: { ...d.appeal, accepted: accept, reply, answeredAt: this.db.now() },
      }
      if (accept && c.message) this.db.replace(c.message)
      if (accept && c.subjectId && this.standings.get(c.subjectId)?.decisionId === d.id)
        this.standings.delete(c.subjectId)
      this.changed()
      return this.get(caseId)
    }
    throw new FakeError("NotFound", "decision")
  }

  person(personId: string): PersonRecord {
    this.requireOwner()
    return {
      standing: this.standings.get(personId) ?? null,
      decisions: [...this.cases.values()]
        .filter((c) => c.subjectId === personId)
        .flatMap((c) => c.decisions.filter((d) => d.action !== "dismiss"))
        .sort((a, b) => b.at - a.at),
      canAct: personId !== this.db.meId,
    }
  }

  sanction(personId: string, action: "suspend" | "ban" | "lift", days: SuspendDays | null, reason: string) {
    this.requireOwner()
    const caseId = this.add(this.look({ kind: "person", id: personId }), [])
    const c = this.cases.get(caseId)!
    c.closedAt = this.db.now()
    const d = this.decision(c, action, reason, action === "suspend" ? days : null)
    if (action === "lift") this.standings.delete(personId)
    else
      this.standings.set(personId, {
        kind: action === "ban" ? "banned" : "suspended",
        until: d.until,
        decisionId: d.id,
      })
    this.changed()
    return this.person(personId)
  }

  trusted(): Array<Person> {
    this.requireOwner()
    return [...this.trustedIds].map((p) => this.db.people.get(p)!)
  }
  setTrusted(personId: string, on: boolean) {
    this.requireOwner()
    if (on) this.trustedIds.add(personId)
    else this.trustedIds.delete(personId)
    this.changed()
    return this.trusted()
  }

  // ---- a Group's moderators ----------------------------------------------------------------------------

  inGroup(groupId: string): Array<GroupReport> {
    return [...this.cases]
      .filter(
        ([, c]) =>
          c.groupId === groupId &&
          c.target.kind === "message" &&
          c.closedAt === null &&
          !c.child &&
          !c.groupDone &&
          c.subjectId !== this.db.meId,
      )
      .map(([caseId, c]) => ({
        id: id<ReportCaseId>(caseId),
        item: c.item,
        reasons: [...new Set(c.entries.map((e) => e.reason))],
        openedAt: c.openedAt,
      }))
  }

  decideInGroup(caseId: string, action: "delete" | "dismiss", reason: string) {
    const c = this.cases.get(caseId)
    if (!c || c.groupDone) throw new FakeError("NotFound", "report")
    c.groupDone = true
    this.decision(c, action, reason, null, true)
    if (action === "delete") this.removeItem(c)
    this.changed()
  }

  // ---- seed --------------------------------------------------------------------------------------------

  seed() {
    const now = this.db.now()
    const decided = (over: Partial<MyDecision>): MyDecision => ({
      id: id<DecisionId>(this.db.nextId("dc")),
      action: "delete",
      kind: "message",
      excerpt: "",
      reason: null,
      at: now - 2 * DAY,
      until: null,
      appealUntil: now - 2 * DAY + APPEAL_WINDOW_MS,
      appeal: null,
      undone: false,
      ...over,
    })
    this.ban = decided({
      action: "ban",
      kind: "person",
      excerpt: "Sami",
      reason: "Several people reported the same prize scam from this account.",
    })
    if (this.db.options.reports === "suspended") {
      const d = decided({
        action: "suspend",
        kind: "person",
        excerpt: "Ali",
        reason: "You kept writing to people who asked you to stop.",
        at: now - DAY,
        until: now + 6 * DAY,
      })
      this.standings.set(this.db.meId, { kind: "suspended", until: d.until, decisionId: d.id })
      this.about = [
        d,
        decided({
          excerpt: "Cheap followers, write to me",
          reason: "Advertising in a Group that isn't about it.",
          at: now - 9 * DAY,
          appealUntil: null,
          appeal: {
            text: "It was a joke between friends.",
            at: now - 8 * DAY,
            dueAt: now + 6 * DAY,
            accepted: false,
            reply: "Other members didn't take it as one.",
            answeredAt: now - 7 * DAY,
          },
        }),
      ]
    }
    if (this.db.options.reports !== undefined || this.db.options.fresh || this.db.options.chats) return
    const entry = (who: string, reason: ReportReason, hours: number, note = ""): ReportEntry => ({
      reporter: this.who(who),
      reason,
      note,
      at: now - hours * HOUR,
    })
    const fakeMessage = (
      by: string,
      words: string,
      place: string | null,
      hours: number,
      files: ReportedItem["files"] = [],
    ) => ({
      ...BLANK,
      kind: "message" as const,
      id: this.db.nextId("m"),
      by: this.who(by),
      words,
      files,
      place,
      at: now - hours * HOUR,
    })
    const put = (item: ReportedItem, subjectId: string, entries: Array<ReportEntry>, over: Partial<Case> = {}) => {
      const caseId = this.add(
        {
          target: { kind: item.kind, id: item.id },
          subjectId,
          groupId: null,
          item,
          earlier: [],
          message: null,
          hidden: false,
          keep: false,
          groupDone: false,
        },
        entries,
        Math.min(...entries.map((e) => e.at)),
      )
      Object.assign(this.cases.get(caseId)!, over)
      return this.cases.get(caseId)!
    }
    const photo = this.db.addMedia(
      { name: "photo.svg", width: 320, height: 240 },
      "image/png",
      1200,
      `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#8a7ff0"/><circle cx="160" cy="120" r="60" fill="#fff"/></svg>')}`,
    )
    put(fakeMessage("p_mahdi", "Look who I met", "Nawah Team · general", 3, [photo]), "p_mahdi", [
      entry("p_zahraa", "child", 2, "I think this is a child from our street."),
    ])
    put(
      fakeMessage(
        "p_mahdi",
        "You won! Send your card number to get the prize: prizes.example/claim",
        "Nawah Team · general",
        27,
      ),
      "p_mahdi",
      [entry("p_hassan", "spam", 26), entry("p_zahraa", "spam", 25, "Third time today.")],
      {
        groupId: "g_team",
        earlier: [fakeMessage("p_hassan", "Who wants to come on Friday?", "Nawah Team · general", 28)],
      },
    )
    put(
      { ...BLANK, kind: "person", id: "p_omar", name: this.who("p_omar")?.name ?? "Omar", about: "@omar" },
      "p_omar",
      [entry("p_hassan", "harassment", 5, "He writes to me every night although I asked him to stop.")],
    )
    const old = put(
      fakeMessage("p_mahdi", "Free coins for everyone who joins", "Book Club · general", 9 * 24),
      "p_mahdi",
      [entry("p_zahraa", "spam", 9 * 24 - 1)],
      { closedAt: now - 8 * DAY },
    )
    this.decision(old, "delete", "Advertising", null)
    old.decisions[0] = {
      ...old.decisions[0]!,
      at: now - 8 * DAY,
      appeal: {
        text: "The coins are real, it is my own game. I only told my friends about it.",
        at: now - 7 * DAY,
        dueAt: now - 7 * DAY + APPEAL_ANSWER_MS,
        accepted: null,
        reply: null,
        answeredAt: null,
      },
    }
    const done = put(
      fakeMessage("p_hassan", "I don't like this film at all", "Book Club · general", 20 * 24),
      "p_hassan",
      [entry("p_mahdi", "other", 20 * 24 - 2)],
      { closedAt: now - 19 * DAY },
    )
    this.decision(done, "dismiss", "", null)
  }
}

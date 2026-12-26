import {
  bitOf,
  turnMode,
  type Bot,
  type BotKind,
  type BotKindChanges,
  type Automation,
  type GroupBot,
  type GroupId,
} from "@nawah/contracts"
import { FakeError, type FakeDb } from "./db.ts"

const id = <T>(s: string | null) => s as T

/** Where a Bot can be used, like the server's `BotKinds` and `bots/kinds.ts` (specs/bot-model/SPEC.md §2). */
export class FakeBotKinds {
  constructor(private readonly db: FakeDb) {}

  private may(groupId: string, flag: "AddBots" | "ManageBots") {
    if (!this.db.members.some((m) => m.groupId === groupId && m.memberId === this.db.meId))
      throw new FakeError("Forbidden", "Not a member of this Group")
    if ((this.db.roleBook.groupBits(groupId, this.db.meId) & bitOf(flag)) === 0n)
      throw new FakeError("Forbidden", `You need the ${flag} permission to do this`)
  }

  private homeOf(kind: BotKind, homeGroupId: string | null | undefined): GroupId | null {
    if (kind === "group" && !homeGroupId) throw new FakeError("Invalid", "Pick the Bot's Group")
    if (kind !== "group" && homeGroupId) throw new FakeError("Invalid", "Only a Bot for one Group has a home Group")
    return id(homeGroupId ?? null)
  }

  /** The kind of a new Bot, checked. */
  forNew(input: {
    kind?: BotKind | undefined
    homeGroupId?: string | null | undefined
    guestAccess?: Bot["guestAccess"] | undefined
  }) {
    const kind = input.kind ?? "everywhere"
    const homeGroupId = this.homeOf(kind, input.homeGroupId)
    this.requireOpen(kind, input)
    if (homeGroupId !== null) this.may(homeGroupId, "AddBots")
    return { kind, homeGroupId }
  }

  requireOpen(
    kind: BotKind,
    change: { guestAccess?: Bot["guestAccess"] | undefined; chatAccess?: Bot["chatAccess"] | undefined },
  ) {
    if (kind === "everywhere") return
    const who = kind === "me" ? "A Bot only for you" : "A Bot for one Group"
    if ((change.guestAccess ?? "off") !== "off") throw new FakeError("Invalid", `${who} has no guest mode`)
    if ((change.chatAccess ?? "owner") !== "owner")
      throw new FakeError("Invalid", `${who} has no Bot Chats with other people`)
  }

  requireEverywhere(bot: Bot, place: "Group" | "channel") {
    if (bot.kind !== "everywhere")
      throw new FakeError(
        "Invalid",
        `This Bot ${bot.kind === "me" ? "is only for you" : "belongs to one Group"}. Change where it can be used to add it to a ${place}`,
      )
  }

  private lostAutomations(bot: Bot, kind: BotKind, home: string | null): Array<Automation> {
    if (kind === "everywhere") return []
    const groupOf = (conversationId: string) => this.db.conversations.get(conversationId)?.groupId ?? null
    return this.db.agents.list(bot.id).filter(({ enabled, when, target }) => {
      if (!enabled) return false
      if (kind === "me")
        return (
          when._tag === "event" ||
          when._tag === "connection" ||
          (target._tag === "conversation" && this.db.conversations.get(target.conversationId)?.kind !== "bot-chat")
        )
      return (
        target._tag === "bot-chat" ||
        (target._tag === "conversation" && groupOf(target.conversationId) !== home) ||
        (when._tag === "event" && when.groupId !== home) ||
        (when._tag === "connection" && this.db.agents.connections.get(when.connectionId)?.groupId !== home)
      )
    })
  }

  changes(botId: string, kind: BotKind, homeGroupId: string | null | undefined): BotKindChanges {
    const bot = this.db.ownBot(botId)
    const home = this.homeOf(kind, homeGroupId)
    const some = kind !== "everywhere"
    return {
      groups: some
        ? this.db.members
            .filter((m) => m.memberId === botId && m.groupId !== home)
            .map((m) => ({ id: m.groupId, name: this.db.groups.get(m.groupId)!.name }))
        : [],
      channels: some
        ? [...this.db.channels.members]
            .filter(([, members]) => members.has(botId))
            .map(([channelId]) => ({ id: id(channelId), name: this.db.channels.get(channelId).name }))
        : [],
      myBotChat: kind === "group" && this.myChat(botId) !== null,
      otherBotChats: 0,
      guestMode: some && bot.guestAccess !== "off",
      automations: this.lostAutomations(bot, kind, home).map((a) => ({ id: a.id, name: a.name })),
    }
  }

  private myChat(botId: string): string | null {
    for (const c of this.db.conversations.values())
      if (c.kind === "bot-chat" && c.botId === botId && this.db.participants.get(c.id)!.has(this.db.meId)) return c.id
    return null
  }

  set(botId: string, kind: BotKind, homeGroupId: string | null | undefined): Bot {
    const bot = this.db.ownBot(botId)
    const home = this.homeOf(kind, homeGroupId)
    const inside = this.db.members.some((m) => m.groupId === home && m.memberId === botId)
    if (home !== null && !inside) this.may(home, "AddBots")
    const lost = this.changes(botId, kind, home)
    for (const g of lost.groups) {
      this.db.removeMemberUnchecked(g.id, botId)
      this.db.groupNotice(g.id, { type: "left", member: id(botId) })
    }
    for (const ch of lost.channels) this.db.channels.dropBot(ch.id, botId)
    if (lost.myBotChat) {
      const chat = this.myChat(botId)!
      this.db.participants.get(chat)!.clear()
      this.db.emit({ _tag: "HomeRowRemoved", conversationId: id(chat), groupId: null })
    }
    for (const a of lost.automations) this.db.agents.pause(a.id)
    const closed = kind === "everywhere" ? {} : ({ chatAccess: "owner", guestAccess: "off" } as const)
    const next = this.db.saveBot({ ...bot, ...closed, kind, homeGroupId: home })
    if (home !== null && !inside) this.db.joinGroup(home, botId)
    this.stopElsewhere(botId)
    return next
  }

  /** Its turns where it isn't any more stop. */
  private stopElsewhere(botId: string) {
    for (const t of this.db.turns.values())
      if (t.botId === botId && !this.db.participants.get(t.conversationId)?.has(botId)) this.db.stop(t.id)
  }

  /** `memberId` left the Group: the Bots made for it alone (theirs, or itself) become "me", their automations paused. */
  sendHome(groupId: string, memberId: string) {
    for (const bot of this.db.bots.values()) {
      if (bot.homeGroupId !== groupId || (bot.ownerId !== memberId && bot.id !== memberId)) continue
      this.db.saveBot({ ...bot, kind: "me", homeGroupId: null })
      for (const a of this.db.agents.automations.values())
        if (a.botId === bot.id && a.enabled) this.db.agents.pause(a.id)
      if (bot.id !== memberId) {
        this.db.removeMemberUnchecked(groupId, bot.id)
        this.db.groupNotice(groupId, { type: "left", member: id(bot.id) })
      }
      this.stopElsewhere(bot.id)
    }
  }

  inGroup(groupId: string): Array<GroupBot> {
    this.may(groupId, "ManageBots")
    return this.db.members
      .flatMap((m) => {
        const bot = m.groupId === groupId ? this.db.bots.get(m.memberId) : undefined
        return bot ? [bot] : []
      })
      .map((bot): GroupBot => {
        const place = this.db.placeOf(bot.id, groupId)
        const as = (level: "owner" | "trusted" | "user") =>
          turnMode({
            bot,
            level,
            place,
            outside: false,
            outsidePerson: false,
            serverMax: this.db.serverRules.botMaxAccess,
          }).mode
        return {
          botId: bot.id,
          groupId: id(groupId),
          handle: bot.handle,
          displayName: bot.displayName,
          photoUpdatedAt: bot.photoUpdatedAt,
          avatar: bot.avatar,
          ownerId: bot.ownerId,
          ownerName: this.db.people.get(bot.ownerId)?.displayName ?? "",
          kind: bot.kind,
          modes: { owner: as("owner"), trusted: as("trusted"), user: as("user") },
          limitMode: place.limitMode,
        }
      })
      .sort((a, b) => (a.handle < b.handle ? -1 : 1))
  }
}

import { Effect, Schema } from "effect"
import { describe, expect, it } from "vitest"
import {
  AgentRpcs,
  Approval,
  ApprovalRule,
  Bot,
  ConnectorCommand,
  DEFAULT_GATES,
  DEFAULT_LEVEL_CAPS,
  effectiveGates,
  LiveEvent,
  NawahRpcs,
  type RuntimeMode,
  standInLimit,
  supportedMode,
  CommandResult,
  TurnEvent,
  turnMode,
  type TurnModeInput,
} from "../src/index.ts"

const decode = <S extends Schema.Top>(schema: S, value: unknown) =>
  Schema.decodeUnknownSync(schema as unknown as Schema.Codec<S["Type"], unknown>)(value)
const encode = <S extends Schema.Top>(schema: S, value: S["Type"]) =>
  Schema.encodeUnknownSync(schema as unknown as Schema.Codec<S["Type"], unknown>)(value)

// ---- What a client from before the Bot model decodes with: literal copies, never edited -----------------

const OldMode = Schema.Literals(["approval-required", "auto-accept-edits", "auto", "full-access"])
const OldBot = Schema.Struct({
  id: Schema.String,
  ownerId: Schema.String,
  handle: Schema.String,
  displayName: Schema.String,
  connectorId: Schema.String,
  t3ProjectId: Schema.String,
  t3ProjectName: Schema.String,
  replyIn: Schema.Literals(["mention", "mention-or-reply"]),
  chatMode: Schema.Literals(["threads", "single"]),
  runsOn: Schema.Literals(["owner", "user-then-owner", "user"]).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("owner" as const)),
  ),
  runtimeMode: OldMode,
  model: Schema.NullOr(Schema.Struct({ instanceId: Schema.String, model: Schema.String })),
  photoUpdatedAt: Schema.NullOr(Schema.Number),
  createdAt: Schema.Number,
})
const OldStatus = Schema.Struct({
  botId: Schema.String,
  state: Schema.Literals(["idle", "working", "needs-you", "off"]),
  detail: Schema.NullOr(Schema.String),
})
const OldEvent = Schema.Union([Schema.TaggedStruct("BotStatusChanged", { status: OldStatus })])
const OldApproval = Schema.Struct({
  id: Schema.String,
  botId: Schema.String,
  turnId: Schema.String,
  conversationId: Schema.String,
  t3RequestId: Schema.String,
  tool: Schema.String,
  summary: Schema.String,
  detail: Schema.NullOr(Schema.String),
  questions: Schema.NullOr(Schema.Array(Schema.Unknown)),
  answers: Schema.NullOr(Schema.Unknown),
  state: Schema.Literals(["pending", "allowed", "denied", "expired"]),
  decidedBy: Schema.NullOr(Schema.String),
  decidedAt: Schema.NullOr(Schema.Number),
  createdAt: Schema.Number,
})
const OldRule = Schema.Struct({
  id: Schema.String,
  botId: Schema.String,
  tool: Schema.String,
  pattern: Schema.NullOr(Schema.String),
  createdBy: Schema.String,
  createdAt: Schema.Number,
})
/** The update an older app sends: always whole, with `runsOn`. */
const oldUpdate = {
  botId: "b_1",
  displayName: "Pony",
  replyIn: "mention",
  runsOn: "user",
  runtimeMode: "auto",
  model: null,
}

const oldBot = {
  id: "b_1",
  ownerId: "p_1",
  handle: "pony",
  displayName: "Pony",
  connectorId: "k_1",
  t3ProjectId: "proj",
  t3ProjectName: "Proj",
  replyIn: "mention",
  chatMode: "threads",
  runtimeMode: "auto",
  model: null,
  photoUpdatedAt: null,
  createdAt: 1,
}
const status = { botId: "b_1", state: "idle", detail: null }
const oldApproval = {
  id: "a_1",
  botId: "b_1",
  turnId: "t_1",
  conversationId: "c_1",
  t3RequestId: "r_1",
  tool: "command",
  summary: "git status",
  detail: null,
  questions: null,
  answers: null,
  state: "pending",
  decidedBy: null,
  decidedAt: null,
  createdAt: 1,
}
const oldRule = { id: "x_1", botId: "b_1", tool: "command", pattern: "git status", createdBy: "p_1", createdAt: 1 }

describe("wire: a new client with an older server", () => {
  it("a Bot, its event, an approval and a rule without the new keys", () => {
    expect(decode(Bot, oldBot)).toMatchObject({
      ownFolder: false,
      computerName: null,
      gatesFollowMode: false,
      avatar: null,
      hideInT3: true,
    })
    expect(decode(Bot, { ...oldBot, runsOn: "user" })).toMatchObject({ id: "b_1" })
    expect(decode(LiveEvent, { _tag: "BotStatusChanged", status })).toEqual({ _tag: "BotStatusChanged", status })
    expect(decode(LiveEvent, { _tag: "RunnerStatusChanged", status })).toMatchObject({ _tag: "RunnerStatusChanged" })
    expect(decode(Approval, oldApproval)).toMatchObject({ reason: null, similar: null })
    expect(decode(ApprovalRule, oldRule)).toMatchObject({ match: "exact" })
  })
})

describe("wire: an older client with the new server", () => {
  const bot = {
    ...decode(Bot, oldBot),
    t3ProjectId: "" as never,
    t3ProjectName: "",
    ownFolder: true,
    computerName: "laptop",
    gatesFollowMode: true,
  }
  it("a Bot in its own folder, and the event that carries it", () => {
    expect(decode(OldBot, encode(Bot, bot))).toMatchObject({ t3ProjectId: "", t3ProjectName: "", runsOn: "owner" })
    const event = encode(LiveEvent, { _tag: "BotStatusChanged", status, bot } as never)
    expect(decode(OldEvent, event)).toEqual({ _tag: "BotStatusChanged", status })
  })
  it("an approval with its reason, a prefix rule", () => {
    const approval = { ...decode(Approval, oldApproval), reason: "group-limit", similar: "git status" } as const
    expect(decode(OldApproval, encode(Approval, approval))).toEqual(oldApproval)
    expect(decode(OldRule, encode(ApprovalRule, { ...decode(ApprovalRule, oldRule), match: "prefix" }))).toEqual(
      oldRule,
    )
  })
  it("its whole update still decodes; `runsOn` is dropped", () => {
    const { payloadSchema } = NawahRpcs.requests.get("bots.update")!
    const { runsOn: _, ...kept } = oldUpdate
    expect(decode(payloadSchema, oldUpdate)).toEqual(kept)
    expect(decode(payloadSchema, { botId: "b_1", paused: true })).toEqual({ botId: "b_1", paused: true })
    expect(NawahRpcs.requests.has("bots.myRunner")).toBe(true)
    expect(AgentRpcs.requests.has("bots.move")).toBe(true)
  })
})

describe("wire: connectors", () => {
  const start = {
    _tag: "StartTurn",
    commandId: "c",
    turnId: "t",
    projectId: "p",
    t3ThreadId: null,
    title: "x",
    text: "hi",
    runtimeMode: "auto",
    model: null,
  }
  const asked = { _tag: "ApprovalRequested", turnId: "t", requestId: "r", tool: "command", summary: "ls", detail: null }
  it("StartTurn from an older server, and an approval from an older connector", () => {
    expect(decode(ConnectorCommand, { ...start, preferModel: null })).toEqual(start)
    expect(decode(TurnEvent, asked)).toEqual(asked)
  })
  it("hiding T3 threads: StartTurn keeps the flag, HideThreads decodes", () => {
    expect(decode(ConnectorCommand, { ...start, hideInT3: true })).toEqual({ ...start, hideInT3: true })
    const hide = { _tag: "HideThreads", commandId: "c", t3ThreadIds: ["a", "b"], hidden: false }
    expect(decode(ConnectorCommand, hide)).toEqual(hide)
  })
  it("an older server drops the whole text a new connector sends", () => {
    const Old = Schema.TaggedStruct("ApprovalRequested", {
      turnId: Schema.String,
      requestId: Schema.String,
      tool: Schema.String,
      summary: Schema.String,
      detail: Schema.NullOr(Schema.String),
    })
    expect(decode(Old, encode(TurnEvent, { ...asked, text: "ls\nrm x", shell: "posix" } as never))).toEqual(asked)
  })
})

describe("turnMode", () => {
  const caps = (trusted: RuntimeMode | null, user: RuntimeMode | null) => ({
    trusted: { ...DEFAULT_LEVEL_CAPS.trusted, runtimeMode: trusted },
    user: { ...DEFAULT_LEVEL_CAPS.user, runtimeMode: user },
  })
  const place = (p: Partial<NonNullable<TurnModeInput["place"]>>) => ({
    mode: null,
    memberMode: null,
    limitMode: null,
    ...p,
  })
  const run = (
    runtimeMode: RuntimeMode,
    level: TurnModeInput["level"],
    p: TurnModeInput["place"] = null,
    levelCaps = DEFAULT_LEVEL_CAPS,
    outside = false,
    outsidePerson = false,
    serverMax: RuntimeMode = "full-access",
  ) => {
    const r = turnMode({ bot: { runtimeMode, levelCaps }, level, place: p, outside, outsidePerson, serverMax })
    return [r.mode, r.reason]
  }

  it("the owner: the Group's mode, else the Bot's", () => {
    expect(run("full-access", "owner")).toEqual(["full-access", "provider"])
    expect(run("auto", "owner", place({}))).toEqual(["auto", "mode"])
    expect(run("auto", "owner", place({ mode: "full-access" }))).toEqual(["full-access", "provider"])
    expect(run("full-access", "owner", place({ mode: "approval-required" }))).toEqual(["approval-required", "mode"])
  })
  it("others stay at Ask until the owner raises them, and never above the owner's mode", () => {
    expect(run("full-access", "user")).toEqual(["approval-required", "member-mode"])
    expect(run("full-access", "user", place({ mode: "full-access" }))).toEqual(["approval-required", "member-mode"])
    expect(run("full-access", "user", place({ memberMode: "full-access" }))).toEqual(["full-access", "provider"])
    expect(run("auto", "user", place({ memberMode: "full-access" }))).toEqual(["auto", "mode"])
    expect(run("full-access", "user", null, caps(null, null))).toEqual(["full-access", "provider"])
  })
  it("trusted people keep their own cap when it allows more", () => {
    expect(run("full-access", "trusted")).toEqual(["full-access", "provider"])
    expect(run("full-access", "trusted", place({ memberMode: "approval-required" }))[0]).toBe("full-access")
    const strict = caps("auto-accept-edits", "approval-required")
    expect(run("full-access", "trusted", place({ memberMode: "auto" }), strict)).toEqual(["auto", "member-mode"])
    expect(run("full-access", "trusted", place({ memberMode: "approval-required" }), strict)[0]).toBe(
      "auto-accept-edits",
    )
  })
  it("a Group's limit holds for everyone, the owner too", () => {
    const limit = place({ mode: "full-access", memberMode: "full-access", limitMode: "auto-accept-edits" })
    for (const level of ["owner", "trusted", "user"] as const)
      expect(run("full-access", level, limit)).toEqual(["auto-accept-edits", "group-limit"])
    expect(run("approval-required", "owner", place({ limitMode: "full-access" }))).toEqual([
      "approval-required",
      "mode",
    ])
  })
  it("the server owner's highest mode comes last, and says so only when it lowered the turn", () => {
    const capped = (serverMax: RuntimeMode, p: TurnModeInput["place"] = null, mode: RuntimeMode = "full-access") =>
      run(mode, "owner", p, DEFAULT_LEVEL_CAPS, false, false, serverMax)
    expect(capped("auto")).toEqual(["auto", "server-limit"])
    expect(capped("auto-accept-edits", place({ mode: "full-access", limitMode: "auto" }))).toEqual([
      "auto-accept-edits",
      "server-limit",
    ])
    expect(capped("auto", place({ limitMode: "auto-accept-edits" }))).toEqual(["auto-accept-edits", "group-limit"])
    expect(capped("auto", null, "auto")).toEqual(["auto", "mode"])
  })
  it("outside turns always ask", () => {
    const open = place({ mode: "full-access", memberMode: "full-access" })
    for (const level of ["owner", "trusted", "user"] as const)
      expect(run("full-access", level, open, caps(null, null), true)).toEqual(["approval-required", "outside"])
  })
  it("the members' mode never reaches an outside person, with a looser `outsideCode` either", () => {
    const visitor = (p: TurnModeInput["place"], levelCaps = DEFAULT_LEVEL_CAPS, mode: RuntimeMode = "full-access") =>
      run(mode, "user", p, levelCaps, false, true)
    const raised = place({ memberMode: "full-access" })
    expect(visitor(raised)).toEqual(["approval-required", "outside"])
    // The Bot's own `user` cap is what the owner chose for them; a Group's mode and limit still lower it.
    const open = caps(null, "auto")
    expect(visitor(raised, open)).toEqual(["auto", "outside"])
    expect(visitor(place({ memberMode: "approval-required" }), open)[0]).toBe("auto")
    expect(visitor(place({ ...raised, mode: "approval-required" }), open)[0]).toBe("approval-required")
    expect(visitor(place({ ...raised, limitMode: "approval-required" }), open)).toEqual([
      "approval-required",
      "group-limit",
    ])
  })
})

describe("supportedMode and effectiveGates", () => {
  it("stands in for a mode the provider lacks", () => {
    const ask = ["approval-required"] as const
    expect(supportedMode("auto", ["approval-required", "full-access"])).toBe("full-access")
    expect(supportedMode("auto", ask)).toBe("approval-required")
    expect(supportedMode("full-access", ["approval-required", "auto"])).toBe("auto")
    expect(supportedMode("full-access", ask)).toBe("approval-required")
    expect(supportedMode("auto-accept-edits", ["approval-required", "auto", "full-access"])).toBe("approval-required")
    expect(supportedMode("auto", undefined)).toBe("auto")
    expect(supportedMode("full-access", [])).toBe("full-access")
  })
  it("only the owner goes from Auto to Full access, and never above a Group's limit", () => {
    const noAuto = ["approval-required", "full-access"] as const
    const runs = (...input: Parameters<typeof standInLimit>) => supportedMode("auto", noAuto, standInLimit(...input))
    expect([runs("owner", null), runs("owner", "full-access"), runs("owner", "auto")]).toEqual([
      "full-access",
      "full-access",
      "approval-required",
    ])
    for (const level of ["trusted", "user"] as const)
      expect([runs(level, null), runs(level, "full-access")]).toEqual(["approval-required", "approval-required"])
    expect(supportedMode("auto", ["auto", "full-access"], "auto")).toBe("auto")
    // The strictest of the Group's and the server's.
    expect(standInLimit("owner", "auto", "auto-accept-edits")).toBe("auto-accept-edits")
    expect(standInLimit("user", null, "full-access")).toBe("auto")
    expect(supportedMode("auto", ["approval-required", "auto-accept-edits", "full-access"], "auto")).toBe(
      "approval-required",
    )
  })
  it("promise and spend follow the mode until set by hand", () => {
    const levels = (mode: RuntimeMode, gatesFollowMode = true) => {
      const g = effectiveGates({ gates: DEFAULT_GATES, gatesFollowMode }, mode)
      expect({ ...g, promise: "always", spend: "always" }).toEqual(DEFAULT_GATES)
      return [g.promise, g.spend]
    }
    expect(levels("approval-required")).toEqual(["always", "always"])
    expect(levels("auto-accept-edits")).toEqual(["always", "always"])
    expect(levels("auto")).toEqual(["unsure", "unsure"])
    expect(levels("full-access")).toEqual(["never", "never"])
    expect(levels("full-access", false)).toEqual(["always", "always"])
  })
  it("an older connector's results and requests, without what resuming and Nawah's own tools need, still decode", () => {
    const started = { commandId: "c_1", ok: true, error: null, t3ThreadId: "th_1" }
    expect(decode(CommandResult, started)).toEqual(started)
    const asked = {
      _tag: "ApprovalRequested",
      turnId: "t_1",
      requestId: "r_1",
      tool: "command",
      summary: "ls",
      detail: null,
    }
    expect(decode(TurnEvent, asked)).toEqual(asked)
    // And one of ours keeps the call's arguments as they are.
    const ours = { ...asked, nawahTool: { name: "wake_done", input: { notify: false } } }
    expect(decode(TurnEvent, encode(TurnEvent, ours as never))).toEqual(ours)
  })
  it("an Approval from an older server has no action and no Group; one from a newer names what this app doesn't know", () => {
    const old = {
      id: "a_1",
      botId: "b_1",
      turnId: "t_1",
      conversationId: "c_1",
      t3RequestId: "r",
      tool: "command",
      summary: "ls",
      detail: null,
      questions: null,
      answers: null,
      state: "pending",
      decidedBy: null,
      decidedAt: null,
      createdAt: 1,
    }
    expect(decode(Approval, old)).toMatchObject({ action: null, groupId: null })
    const action = {
      tool: "moon_land",
      input: { a: [1, null] },
      names: { x: { kind: "crater", name: "Tycho", depth: 5 }, y: null },
    }
    expect(decode(Approval, { ...old, action }).action).toEqual({
      ...action,
      names: { x: { kind: "crater", name: "Tycho" }, y: null },
    })
  })
})

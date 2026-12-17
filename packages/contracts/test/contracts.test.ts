import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import {
  BeforeSeq,
  RoomTopic,
  ClientId,
  findMentionTokens,
  Handle,
  LiveEvent,
  MessageBody,
  NawahRpcs,
  ConnectorRpcs,
} from "../src/index.ts"

describe("contracts", () => {
  it("finds mentions at word starts only", () => {
    expect(findMentionTokens("@ali hi (@bot_1) mail@x.io @no")).toEqual([
      { handle: "ali", start: 0, end: 4 },
      { handle: "bot_1", start: 9, end: 15 },
    ])
  })
  it.effect("rejects bad handles and empty or oversize bodies", () =>
    Effect.gen(function* () {
      for (const bad of ["Al", "ali!", "a".repeat(31)])
        expect((yield* Effect.exit(Schema.decodeUnknownEffect(Handle)(bad)))._tag).toBe("Failure")
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(MessageBody)("")))._tag).toBe("Failure")
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(MessageBody)("x".repeat(8001))))._tag).toBe("Failure")
    }),
  )
  it.effect("bounds the heartbeat client id", () =>
    Effect.gen(function* () {
      for (const bad of ["", "c".repeat(65)])
        expect((yield* Effect.exit(Schema.decodeUnknownEffect(ClientId)(bad)))._tag).toBe("Failure")
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(ClientId)("c".repeat(64))))._tag).toBe("Success")
    }),
  )
  it.effect("keeps beforeSeq inside Postgres int4", () =>
    Effect.gen(function* () {
      for (const bad of [1e10, 2_147_483_648, -1, 1.5])
        expect((yield* Effect.exit(Schema.decodeUnknownEffect(BeforeSeq)(bad)))._tag, String(bad)).toBe("Failure")
      for (const ok of [null, 0, 2_147_483_647])
        expect((yield* Effect.exit(Schema.decodeUnknownEffect(BeforeSeq)(ok)))._tag, String(ok)).toBe("Success")
    }),
  )
  it.effect("caps room topics at 250 characters, in the Room and in both room payloads", () =>
    Effect.gen(function* () {
      const long = "t".repeat(251)
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(RoomTopic)(long)))._tag).toBe("Failure")
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(RoomTopic)("t".repeat(250))))._tag).toBe("Success")
      const create = Schema.decodeUnknownEffect(NawahRpcs.requests.get("groups.createRoom")!.payloadSchema)
      const update = Schema.decodeUnknownEffect(NawahRpcs.requests.get("groups.updateRoom")!.payloadSchema)
      expect(
        (yield* Effect.exit(create({ groupId: "g_1", name: "ok", sectionId: null, topic: long, icon: null })))._tag,
      ).toBe("Failure")
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: long, icon: null })))._tag).toBe("Failure")
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: "short", icon: "👨‍👩‍👧" })))._tag).toBe(
        "Success",
      )
      // An icon is one emoji, not a sentence, and never empty.
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: null, icon: "x".repeat(17) })))._tag).toBe(
        "Failure",
      )
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: null, icon: "" })))._tag).toBe("Failure")
      // Apps from before icons send none; both calls still decode.
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: null })))._tag).toBe("Success")
      expect((yield* Effect.exit(create({ groupId: "g_1", name: "ok", sectionId: null, topic: null })))._tag).toBe(
        "Success",
      )
    }),
  )
  it.effect("round-trips a live event", () =>
    Effect.gen(function* () {
      const ev = { _tag: "Typing", conversationId: "c_1", memberId: "p_1" }
      const decoded = yield* Schema.decodeUnknownEffect(LiveEvent)(ev)
      expect(yield* Schema.encodeEffect(LiveEvent)(decoded)).toEqual(ev)
    }),
  )
  it("declares every rpc once", () => {
    expect(NawahRpcs.requests.size).toBeGreaterThan(40)
    expect([...ConnectorRpcs.requests.keys()]).toEqual([
      "connector.hello",
      "connector.commands",
      "connector.result",
      "connector.turnEvent",
    ])
  })
})

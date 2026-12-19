import { it } from "@effect/vitest"
import type { ConversationId } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { groupWith, person, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { asMember } from "../util.ts"
import { InboxService } from "./InboxService.ts"

it.layer(TestApp, { timeout: 120_000 })("InboxService: conversations the person isn't in", (it) => {
  it.effect("keeps bot-request and approval items for a conversation the owner can't see, drops the rest", () =>
    Effect.gen(function* () {
      const inbox = yield* InboxService
      const { owner, rooms } = yield* groupWith(["ann"])
      const outsider = yield* person("zed")
      const conversationId: ConversationId = rooms[0]!.conversationId
      const item = (kind: "bot-request" | "approval" | "mention") => ({
        personId: outsider.id,
        kind,
        actorId: asMember(owner.id),
        conversationId,
        preview: kind,
      })
      const made = yield* inbox.create([item("bot-request"), item("approval"), item("mention")])
      expect(made.map((i) => i.kind).sort()).toEqual(["approval", "bot-request"])
      expect((yield* inbox.list(outsider.id, null, 20)).map((i) => i.kind).sort()).toEqual(["approval", "bot-request"])

      // The item names the conversation, but that doesn't let the person read it.
      const failed = yield* Effect.flip((yield* MessageService).list(outsider.id, conversationId, null, 20))
      expect(["Forbidden", "NotFound"]).toContain(failed._tag)
    }),
  )
})

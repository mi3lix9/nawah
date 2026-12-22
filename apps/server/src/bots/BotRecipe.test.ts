import { it } from "@effect/vitest"
import { BOT_TEMPLATES } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { botWorld, turnStates, until, waitFor } from "../../test/bots.ts"
import { send, TestApp } from "../../test/support.ts"
import { BotService } from "./BotService.ts"

it.layer(TestApp, { timeout: 120_000 })("A Bot's recipe", (it) => {
  it.effect("the recipe: created with a template's values, its version rises only when it changes", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const bots = yield* BotService
      const coder = BOT_TEMPLATES.find((t) => t.id === "coder")!
      expect(new Set(BOT_TEMPLATES.map((t) => t.id)).size).toBe(BOT_TEMPLATES.length)
      expect(w.bot).toMatchObject({ soul: "", instructions: "", recipeVersion: 0 })
      const made = yield* bots.create(w.owner.id, {
        connectorId: w.connectorId,
        t3ProjectId: "proj-1" as never,
        handle: `coder_${Math.random().toString(36).slice(2, 7)}`,
        displayName: "Coder",
        replyIn: "mention",
        chatMode: coder.chatMode,
        soul: coder.soul,
        instructions: coder.instructions,
        runtimeMode: coder.runtimeMode,
        model: null,
      })
      expect(made).toMatchObject({ soul: coder.soul, instructions: coder.instructions, recipeVersion: 1 })
      const change = { displayName: "Coder", replyIn: "mention", runtimeMode: coder.runtimeMode, model: null } as const
      expect((yield* bots.update(w.owner.id, made.id, { ...change, displayName: "Coder 2" })).recipeVersion).toBe(1)
      expect((yield* bots.update(w.owner.id, made.id, { ...change, soul: coder.soul })).recipeVersion).toBe(1)
      expect((yield* bots.update(w.owner.id, made.id, { ...change, soul: "New soul" })).recipeVersion).toBe(2)
      expect((yield* bots.update(w.owner.id, made.id, { ...change, instructions: "More" })).recipeVersion).toBe(3)
    }),
  )

  it.effect(
    "a Bot with no recipe sends none; one with a recipe on the owner's computer sends it for the first message",
    () =>
      Effect.gen(function* () {
        const w = yield* botWorld()
        yield* send(w.owner.id, w.chat.id, "hello")
        yield* until(
          () => w.fake.starts().length,
          (n) => n === 1,
        )
        expect(w.fake.starts()[0]!.recipe).toBeUndefined()
        yield* w.fake.emit(w.bot.id, (turnId) => ({ _tag: "Completed", turnId, text: "ok" }))
        yield* waitFor(turnStates(w.bot.id), (s) => s.join() === "completed")
        yield* Effect.flatMap(BotService, (b) =>
          b.update(w.owner.id, w.bot.id, {
            displayName: "Pony",
            replyIn: "mention",
            runtimeMode: "auto",
            model: null,
            soul: "S",
            instructions: "I",
          }),
        )
        yield* send(w.owner.id, w.chat.id, "again")
        yield* until(
          () => w.fake.starts().length,
          (n) => n === 2,
        )
        expect(w.fake.starts()[1]).toMatchObject({
          recipe: { version: 1, soul: "S", instructions: "I" },
          projectId: "proj-1",
        })
      }),
  )
})

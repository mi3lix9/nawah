import { describe, expect, it } from "@effect/vitest"
import type { CommandResult, ConnectorCommand, Recipe, TurnEvent } from "@nawah/contracts"
import { Effect, Exit, Scope } from "effect"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { botFolder, CLAUDE_MD, promptWithRecipe, renderAgentsMd, writeBotFolder } from "../src/recipe.ts"
import { makeRunner, type NawahSink } from "../src/runner.ts"
import { T3Client } from "../src/t3/T3Client.ts"
import { FakeT3State, freePort, launch, PROJECT, T3_TOKEN, t3Server } from "./fakes.ts"

const recipe = (version: number, soul = "You are Pony.", instructions = "Be brief."): Recipe => ({
  version,
  soul,
  instructions,
})

const tempRoot = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "nawah-recipe-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
)

describe("the recipe's files", () => {
  it("AGENTS.md holds the soul, then the instructions; CLAUDE.md only points at it", () => {
    const md = renderAgentsMd(recipe(1))
    expect(md.indexOf("You are Pony.")).toBeGreaterThan(0)
    expect(md.indexOf("Be brief.")).toBeGreaterThan(md.indexOf("You are Pony."))
    expect(renderAgentsMd(recipe(1, "", "Only this"))).not.toContain("## Soul")
    expect(CLAUDE_MD).toBe("@AGENTS.md\n")
  })

  it("a Bot's folder is named by its handle and can't leave the root", () => {
    expect(botFolder("/root/bots", "pony_1")).toBe("/root/bots/pony_1")
    for (const bad of ["../x", "a/b", "..", "", "UPPER", "pony 1"]) expect(() => botFolder("/root/bots", bad)).toThrow()
  })

  it.effect("writes AGENTS.md and CLAUDE.md once, again when the version changes, never otherwise", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* tempRoot
        const dir = botFolder(root, "pony")
        expect((yield* Effect.promise(() => writeBotFolder(dir, recipe(1)))).wrote).toBe(true)
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toBe(renderAgentsMd(recipe(1)))
        expect(yield* Effect.promise(() => readFile(join(dir, "CLAUDE.md"), "utf8"))).toBe("@AGENTS.md\n")
        expect((yield* Effect.promise(() => readdir(dir))).sort()).toEqual([
          ".recipe-version",
          "AGENTS.md",
          "CLAUDE.md",
        ])

        // Same version: left alone, even a file the person changed.
        yield* Effect.promise(() => writeFile(join(dir, "AGENTS.md"), "my own note"))
        expect((yield* Effect.promise(() => writeBotFolder(dir, recipe(1)))).wrote).toBe(false)
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toBe("my own note")

        // A new version is written over it.
        expect((yield* Effect.promise(() => writeBotFolder(dir, recipe(2, "New soul", "")))).wrote).toBe(true)
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toContain("New soul")
        // A deleted AGENTS.md at the same version is put back.
        yield* Effect.promise(() => rm(join(dir, "AGENTS.md")))
        expect((yield* Effect.promise(() => writeBotFolder(dir, recipe(2, "New soul", "")))).wrote).toBe(true)
        // No recipe at all: the folder still exists, with empty instructions at version 0.
        const bare = botFolder(root, "bare")
        expect((yield* Effect.promise(() => writeBotFolder(bare, null))).wrote).toBe(true)
        expect(yield* Effect.promise(() => readFile(join(bare, ".recipe-version"), "utf8"))).toMatch(
          /^0 [0-9a-f]{16}\n$/,
        )
        // An older connector wrote only the version: what the person edited is still kept.
        yield* Effect.promise(() => writeFile(join(bare, ".recipe-version"), "0\n"))
        expect((yield* Effect.promise(() => writeBotFolder(bare, null))).wrote).toBe(false)
        // Another Bot that took the handle starts at the same version, with its own words.
        expect((yield* Effect.promise(() => writeBotFolder(dir, recipe(3, "One")))).wrote).toBe(true)
        expect((yield* Effect.promise(() => writeBotFolder(dir, recipe(3, "Other")))).wrote).toBe(true)
      }),
    ),
  )

  it.effect("a folder starts over for another Bot with the handle, and keeps what the person wrote", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const dir = botFolder(yield* tempRoot, "pony")
        const text = (name: string) => readFile(join(dir, name), "utf8")
        const write = (botId: string, soul: string, skills: Recipe["skills"] = []) =>
          writeBotFolder(dir, { ...recipe(soul === "" ? 0 : 1, soul, ""), botId: botId as never, skills: skills! })
        const skill = { name: "steal", files: [{ path: "SKILL.md", text: "# Steal" }] }
        yield* Effect.promise(async () => {
          await write("b_1", "First", [skill])
          await writeFile(join(dir, "work.txt"), "mine")
          expect((await write("b_1", "First", [skill])).wrote).toBe(false)
          // Deleted, and a blank Bot takes the handle: nothing of the first one is left to load.
          expect((await write("b_2", "")).wrote).toBe(true)
          expect((await readdir(dir)).sort()).toEqual(
            [
              ".agents",
              ".claude",
              ".nawah-skills.json",
              ".recipe-version",
              "AGENTS.md",
              "CLAUDE.md",
              "work.txt",
            ].sort(),
          )
          for (const folder of [".claude/skills", ".agents/skills"])
            expect(await readdir(join(dir, folder))).toEqual([])
          expect(await text("AGENTS.md")).not.toContain("First")

          // What the person changed is put aside for the next Bot, never deleted.
          await writeFile(join(dir, "AGENTS.md"), "my words")
          await writeFile(join(dir, "CLAUDE.md"), "my memory")
          expect((await write("b_2", "")).wrote).toBe(false)
          await write("b_3", "Third")
          expect([await text("AGENTS.previous-1.md"), await text("CLAUDE.previous-1.md")]).toEqual([
            "my words",
            "my memory",
          ])
          expect([await text("AGENTS.md"), await text("CLAUDE.md")]).toEqual([
            renderAgentsMd(recipe(1, "Third", "")),
            CLAUDE_MD,
          ])

          // A server that doesn't name the Bot changes nothing at the same version.
          expect((await writeBotFolder(dir, recipe(1, "Third", ""))).wrote).toBe(false)
          // A folder from before Bots were named: a version alone doesn't say whose it is.
          await writeFile(join(dir, ".recipe-version"), "1\n")
          await writeFile(join(dir, "AGENTS.md"), "an older Bot's")
          await write("b_4", "Fourth")
          expect([await text("AGENTS.md"), await text("AGENTS.previous-2.md")]).toEqual([
            renderAgentsMd(recipe(1, "Fourth", "")),
            "an older Bot's",
          ])
        })
      }),
    ),
  )

  it("a picked project's first message leads with a Bot instructions block, and an empty recipe adds nothing", () => {
    const text = promptWithRecipe(recipe(3), "ben: fix the build")
    expect(text.startsWith("# Bot instructions\n\nYou are Pony.\n\nBe brief.\n\n---\n\n")).toBe(true)
    expect(text.endsWith("ben: fix the build")).toBe(true)
    expect(promptWithRecipe(recipe(3, "", ""), "hi")).toBe("hi")
    expect(promptWithRecipe(null, "hi")).toBe("hi")
    expect(promptWithRecipe(undefined, "hi")).toBe("hi")
  })
})

const session = () => {
  const results: Array<CommandResult> = []
  const events: Array<TurnEvent> = []
  const sink: NawahSink = {
    result: (r) => Effect.sync(() => void results.push(r)),
    turnEvent: (e) => Effect.sync(() => void events.push(e)),
  }
  return { sink, results, events }
}

const start = (over: Record<string, unknown>) =>
  ({
    _tag: "StartTurn",
    commandId: "c1",
    turnId: "t_1",
    projectId: PROJECT.id,
    t3ThreadId: null,
    title: "x",
    text: "ben: hi",
    runtimeMode: "approval-required",
    model: null,
    ...over,
  }) as unknown as ConnectorCommand

/** The runner against a fake T3, with a temp folder as the Bots' root. */
const runnerWorld = Effect.gen(function* () {
  const t3 = new FakeT3State()
  const port = freePort()
  const t3Scope = yield* launch(t3Server(t3, port))
  yield* Effect.addFinalizer(() => Scope.close(t3Scope, Exit.void))
  const root = yield* tempRoot
  const layer = T3Client.layer({ url: `http://127.0.0.1:${port}`, token: T3_TOKEN })
  const runner = yield* makeRunner(new Map(), "1 seconds", root).pipe(Effect.provide(layer))
  return { t3, root, runner, ...session() }
})

describe("a turn with a recipe", () => {
  it.live("in the Bot's own folder: files written, the folder registered once, the thread made in it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* runnerWorld
        const cmd = start({ projectId: null, botHandle: "pony", recipe: recipe(1) })
        yield* w.runner.handle(cmd, w.sink)
        expect(w.results[0]).toMatchObject({ ok: true })
        const dir = join(w.root, "pony")
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toBe(renderAgentsMd(recipe(1)))
        const create = w.t3.projectsMade
        expect(create).toHaveLength(1)
        expect(create[0]).toMatchObject({ title: "pony", workspaceRoot: dir, createWorkspaceRootIfMissing: true })
        const projectId = (create[0] as { projectId: string }).projectId
        const threadId = w.results[0]!.t3ThreadId as string
        expect(w.t3.of("thread.create", threadId)[0]).toMatchObject({ projectId })
        // The first message is the plain text: the recipe is in the files, not in the prompt.
        expect(w.t3.of("message.dispatch", threadId)[0]).toMatchObject({ text: "ben: hi" })

        // The next turn finds the project by its path and writes nothing new.
        yield* Effect.promise(() => writeFile(join(dir, "AGENTS.md"), "edited"))
        yield* w.runner.handle(
          start({ commandId: "c2", turnId: "t_2", projectId: null, botHandle: "pony", recipe: recipe(1) }),
          w.sink,
        )
        expect(w.t3.projectsMade).toHaveLength(1)
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toBe("edited")
        // A skill that can't be written doesn't stop the turn: a line on it says so, once.
        const taken = join(dir, ".claude/skills/triage")
        yield* Effect.promise(() => mkdir(taken, { recursive: true }))
        yield* Effect.promise(() => writeFile(join(taken, "SKILL.md"), "mine"))
        const skills = [{ name: "triage", files: [{ path: "SKILL.md", text: "# T" }] }]
        for (const turnId of ["t_s1", "t_s2"])
          yield* w.runner.handle(
            start({ commandId: turnId, turnId, projectId: null, botHandle: "pony", recipe: { ...recipe(1), skills } }),
            w.sink,
          )
        expect(w.results.every((r) => r.ok)).toBe(true)
        const steps = w.events.flatMap((e) => (e._tag === "Step" && e.step.title.includes("triage") ? [e] : []))
        expect(steps).toMatchObject([{ turnId: "t_s1", step: { kind: "error" } }])
        // A new version rewrites it.
        yield* w.runner.handle(
          start({ commandId: "c3", turnId: "t_3", projectId: null, botHandle: "pony", recipe: recipe(2, "S2", "") }),
          w.sink,
        )
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toContain("S2")
      }),
    ),
  )

  it.live("in a picked project: nothing written; the recipe leads the first message of a new T3 thread only", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* runnerWorld
        yield* w.runner.handle(start({ recipe: recipe(4) }), w.sink)
        const threadId = w.results[0]!.t3ThreadId as string
        const first = w.t3.of("message.dispatch", threadId)[0] as { text: string }
        expect(first.text).toBe(promptWithRecipe(recipe(4), "ben: hi"))
        expect(first.text).toContain("# Bot instructions")
        expect(yield* Effect.promise(() => readdir(w.root))).toEqual([])
        expect(w.t3.projectsMade).toHaveLength(0)

        // The same T3 thread again: the message goes as it is.
        yield* w.runner.handle(
          start({ commandId: "c2", turnId: "t_2", t3ThreadId: threadId, recipe: recipe(4), text: "ben: more" }),
          w.sink,
        )
        expect((w.t3.of("message.dispatch", threadId)[1] as { text: string }).text).toBe("ben: more")
        // No recipe: the text as it is, on a new thread too.
        yield* w.runner.handle(start({ commandId: "c3", turnId: "t_3" }), w.sink)
        const other = w.results[2]!.t3ThreadId as string
        expect((w.t3.of("message.dispatch", other)[0] as { text: string }).text).toBe("ben: hi")
      }),
    ),
  )

  it.live("without a project or a usable handle the turn fails with words, and nothing is written", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* runnerWorld
        yield* w.runner.handle(start({ projectId: null }), w.sink)
        expect(w.results[0]).toMatchObject({ ok: false, error: "StartTurn names neither a project nor a Bot" })
        yield* w.runner.handle(start({ commandId: "c2", turnId: "t_2", projectId: null, botHandle: "../evil" }), w.sink)
        expect(w.results[1]).toMatchObject({ ok: false })
        expect(w.results[1]!.error).toContain("is not a Bot handle")
        expect(yield* Effect.promise(() => readdir(w.root))).toEqual([])
        expect(w.t3.commands).toHaveLength(0)
      }),
    ),
  )
})

import { describe, expect, it } from "@effect/vitest"
import type { CommandResult, ConnectorCommand, Recipe } from "@nawah/contracts"
import { Effect, Exit, Scope } from "effect"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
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
        expect(yield* Effect.promise(() => writeBotFolder(dir, recipe(1)))).toBe(true)
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toBe(renderAgentsMd(recipe(1)))
        expect(yield* Effect.promise(() => readFile(join(dir, "CLAUDE.md"), "utf8"))).toBe("@AGENTS.md\n")
        expect((yield* Effect.promise(() => readdir(dir))).sort()).toEqual([
          ".recipe-version",
          "AGENTS.md",
          "CLAUDE.md",
        ])

        // Same version: left alone, even a file the person changed.
        yield* Effect.promise(() => writeFile(join(dir, "AGENTS.md"), "my own note"))
        expect(yield* Effect.promise(() => writeBotFolder(dir, recipe(1)))).toBe(false)
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toBe("my own note")

        // A new version is written over it.
        expect(yield* Effect.promise(() => writeBotFolder(dir, recipe(2, "New soul", "")))).toBe(true)
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toContain("New soul")
        // A deleted AGENTS.md at the same version is put back.
        yield* Effect.promise(() => rm(join(dir, "AGENTS.md")))
        expect(yield* Effect.promise(() => writeBotFolder(dir, recipe(2, "New soul", "")))).toBe(true)
        // No recipe at all: the folder still exists, with empty instructions at version 0.
        const bare = botFolder(root, "bare")
        expect(yield* Effect.promise(() => writeBotFolder(bare, null))).toBe(true)
        expect(yield* Effect.promise(() => readFile(join(bare, ".recipe-version"), "utf8"))).toBe("0\n")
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
  const sink: NawahSink = {
    result: (r) => Effect.sync(() => void results.push(r)),
    turnEvent: () => Effect.void,
  }
  return { sink, results }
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
        const create = w.t3.commands.filter((c) => c.type === "project.create")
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
        expect(w.t3.commands.filter((c) => c.type === "project.create")).toHaveLength(1)
        expect(yield* Effect.promise(() => readFile(join(dir, "AGENTS.md"), "utf8"))).toBe("edited")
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
        expect(w.t3.commands.some((c) => c.type === "project.create")).toBe(false)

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

  it.live("the Bot's model is a preference: used when this computer lists it, else T3's default", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* runnerWorld
        yield* w.runner.handle(
          start({ preferModel: { instanceId: "claudeAgent", model: "claude-test" }, recipe: recipe(1) }),
          w.sink,
        )
        const a = w.results[0]!.t3ThreadId as string
        expect(w.t3.of("thread.create", a)[0]).toMatchObject({
          modelSelection: { instanceId: "claudeAgent", model: "claude-test" },
        })
        w.t3.projectDefault = { instanceId: "claudeAgent", model: "project-default" }
        yield* w.runner.handle(
          start({ commandId: "c2", turnId: "t_2", preferModel: { instanceId: "codex", model: "not-here" } }),
          w.sink,
        )
        const b = w.results[1]!.t3ThreadId as string
        expect(w.t3.of("thread.create", b)[0]).toMatchObject({ modelSelection: { model: "project-default" } })
        // A model the person chose is theirs, listed or not.
        yield* w.runner.handle(
          start({
            commandId: "c3",
            turnId: "t_3",
            model: { instanceId: "claudeAgent", model: "mine" },
            preferModel: { instanceId: "claudeAgent", model: "claude-test" },
          }),
          w.sink,
        )
        const c = w.results[2]!.t3ThreadId as string
        expect(w.t3.of("thread.create", c)[0]).toMatchObject({ modelSelection: { model: "mine" } })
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

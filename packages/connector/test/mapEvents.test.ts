import { describe, expect, it } from "vitest"
import { MAX_HTML } from "@nawah/contracts"
import { makeTurnMapper } from "../src/t3/mapEvents.ts"
import type { T3ThreadItem } from "../src/t3/schema.ts"

const RUN = "run-1"
const MSG = "msg-1"
const ev = (type: string, payload: unknown): T3ThreadItem => ({ kind: "event", sequence: 1, event: { type, payload } })
const run = (status: string, id = RUN, userMessageId = MSG) => ev("run.updated", { id, userMessageId, status })
const assistant = (id: string, text: string, runId = RUN) =>
  ev("message.updated", { id, runId, role: "assistant", text })
const item = (fields: Record<string, unknown>) => ev("turn-item.updated", { runId: RUN, status: "running", ...fields })

const pages: Record<string, string> = { "th-u-html": "<html>hi</html>", "big-html": "x".repeat(MAX_HTML + 1) }
const setup = (platform = "linux") => {
  const mapper = makeTurnMapper("t_1", MSG, (id) => pages[id] ?? null, platform)
  mapper.push(run("running"))
  return mapper
}

describe("TurnEvent mapping", () => {
  it("sends the full assistant text so far, only when it changed", () => {
    const m = setup()
    expect(m.push(assistant("a1", "Hel"))).toEqual([{ _tag: "Text", turnId: "t_1", text: "Hel" }])
    expect(m.push(assistant("a1", "Hello"))).toEqual([{ _tag: "Text", turnId: "t_1", text: "Hello" }])
    expect(m.push(assistant("a1", "Hello"))).toEqual([])
  })

  it("joins several assistant messages of the run, in order, and ignores other roles and runs", () => {
    const m = setup()
    m.push(assistant("a1", "First"))
    expect(m.push(assistant("a2", "Second"))).toEqual([{ _tag: "Text", turnId: "t_1", text: "First\n\nSecond" }])
    expect(m.push(ev("message.updated", { id: "u", runId: RUN, role: "user", text: "hi" }))).toEqual([])
    expect(m.push(assistant("x", "other run", "run-0"))).toEqual([])
  })

  it("maps command, file, search and tool items to one Step each", () => {
    const m = setup()
    const steps = [
      item({ id: "i1", type: "command_execution", input: "ls -la\nsecond line" }),
      item({ id: "i2", type: "file_change", fileName: "a.ts" }),
      item({ id: "i3", type: "file_search", pattern: "TODO" }),
      item({ id: "i4", type: "web_search", patterns: ["effect rpc"] }),
      item({ id: "i5", type: "dynamic_tool", toolName: "Fetch" }),
    ].flatMap((i) => m.push(i))
    expect(steps.map((s) => (s._tag === "Step" ? [s.step.kind, s.step.title] : s))).toEqual([
      ["command", "ls -la"],
      ["file", "Edit a.ts"],
      ["search", "Search TODO"],
      ["search", "Web search effect rpc"],
      ["tool", "Fetch"],
    ])
    // The same item again (status change, reconnect replay) is not a second step.
    expect(m.push(item({ id: "i1", type: "command_execution", input: "ls -la", status: "completed" }))).toEqual([])
  })

  it("a subagent is a step, named after its task", () => {
    const m = setup()
    const agent = { id: "s1", type: "subagent", prompt: "Read the config\nand report", result: null }
    expect(m.push(item(agent))).toEqual([
      { _tag: "Step", turnId: "t_1", step: { kind: "tool", title: "Agent: Read the config", detail: null } },
    ])
    expect(m.push(item({ ...agent, status: "completed", result: "done" }))).toEqual([])
    const titled = m.push(item({ ...agent, id: "s2", title: "Explore" }))
    expect(titled).toMatchObject([{ step: { title: "Agent: Explore" } }])
  })

  it("every type that isn't known to be harmless is a step, also one whose fields it can't read", () => {
    const m = setup()
    const titles = [
      item({ id: "n1", type: "thread_created", targetThreadId: "x" }),
      item({ id: "n2", type: "secret_request", label: "Token", reason: "To sign in" }),
      // Its `failure` is text here, an object on an "error".
      item({ id: "n3", type: "link_request", reason: "Another machine", failure: "refused" }),
      item({ id: "n4", type: "handoff_request" }),
      item({ id: "n5", type: "feedback_request" }),
      item({ id: "n6", type: "some_new_tool" }),
      item({ id: "n7", type: "some_new_tool", title: "Look at the moon" }),
      item({ id: "n8", type: "another_tool", title: 5 }),
    ]
      .flatMap((i) => m.push(i))
      .map((e) => (e._tag === "Step" && e.step.kind === "tool" ? e.step.title : e))
    expect(titles).toEqual([
      "Start a T3 Code thread",
      "Ask for a secret in T3 Code",
      "Ask to link a computer in T3 Code",
      "Ask to move the thread to another computer",
      "Ask to send feedback on T3 Code",
      "Some new tool",
      "Look at the moon",
      "Another tool",
    ])
  })

  it("a subagent in a snapshot comes before the end of its run", () => {
    const m = makeTurnMapper("t_1", MSG)
    const events = m.push({
      kind: "snapshot",
      projection: {
        runs: [{ id: RUN, userMessageId: MSG, status: "completed" }],
        messages: [{ id: "a1", runId: RUN, role: "assistant", text: "done" }],
        turnItems: [
          { id: "s1", runId: RUN, type: "subagent", status: "completed", prompt: "look" },
          { id: "s2", runId: RUN, type: "link_request", failure: "refused" },
        ],
      },
    })
    expect(events.map((e) => e._tag)).toEqual(["Text", "Step", "Step", "Completed"])
  })

  it("ignores items of other runs and types it does not show", () => {
    const m = setup()
    expect(
      m.push(
        ev("turn-item.updated", { id: "z", runId: "run-0", status: "running", type: "command_execution", input: "x" }),
      ),
    ).toEqual([])
    for (const type of ["user_message", "assistant_message", "reasoning", "proposed_plan", "notification"])
      expect(m.push(item({ id: type, type }))).toEqual([])
    for (const type of ["system_notice", "checkpoint", "compaction", "handoff", "fork", "run_interrupt_result"])
      expect(m.push(item({ id: type, type }))).toEqual([])
    // Another run's, readable or not.
    expect(m.push(ev("turn-item.updated", { id: "o", runId: "run-0", type: "subagent", title: 5 }))).toEqual([])
  })

  it("turns a pending approval_request into ApprovalRequested, once", () => {
    const m = setup()
    const approval = item({
      id: "ap",
      type: "approval_request",
      status: "pending",
      requestId: "req-9",
      requestKind: "command",
      title: "Bash",
      prompt: "Run `rm -rf build`?\nIt deletes the build folder.",
      reason: "Deletes files",
    })
    expect(m.push(approval)).toEqual([
      {
        _tag: "ApprovalRequested",
        turnId: "t_1",
        requestId: "req-9",
        tool: "Bash",
        summary: "Run `rm -rf build`?",
        detail: "Deletes files",
        // The whole request: the summary is only its first line.
        text: "Run `rm -rf build`?\nIt deletes the build folder.",
        shell: "posix",
      },
    ])
    expect(m.push(approval)).toEqual([])
  })

  it("says a request is a POSIX command only for commands, on systems known to have such a shell", () => {
    const shell = (platform: string, requestKind: string) => {
      const request = { id: "ap", type: "approval_request", status: "pending", requestId: "r", requestKind }
      const [event] = setup(platform).push(item({ ...request, prompt: "git status" }))
      return event?._tag === "ApprovalRequested" ? [event.text, event.shell] : null
    }
    expect(shell("darwin", "command")).toEqual(["git status", "posix"])
    for (const [platform, kind] of [
      ["win32", "command"],
      ["plan9", "command"],
      ["linux", "file-change"],
    ] as const)
      expect(shell(platform, kind)).toEqual(["git status", undefined])
  })

  it("does not ask again for an approval that is already answered", () => {
    const m = setup()
    expect(
      m.push(
        item({ id: "ap", type: "approval_request", status: "completed", requestId: "req-1", requestKind: "command" }),
      ),
    ).toEqual([])
  })

  const ask = (fields: Record<string, unknown> = {}) =>
    item({
      id: "q",
      type: "user_input_request",
      status: "pending",
      requestId: "r1",
      questions: [
        {
          id: "q1",
          header: "Pick",
          question: "Which one?",
          options: [
            { label: "A", description: "first", value: "a" },
            { label: "B", description: "second" },
          ],
        },
      ],
      ...fields,
    })
  const asked = {
    _tag: "QuestionAsked",
    turnId: "t_1",
    requestId: "r1",
    questions: [
      {
        id: "q1",
        header: "Pick",
        question: "Which one?",
        options: [
          { label: "A", description: "first", value: "a" },
          { label: "B", description: "second", value: null },
        ],
        multiSelect: false,
        allowCustomAnswer: true,
      },
    ],
  }

  it("turns an open user_input_request into one QuestionAsked and keeps the turn going", () => {
    const m = setup()
    expect(m.push(ask())).toEqual([asked])
    expect(m.done()).toBe(false)
    expect(m.push(ask())).toEqual([])
  })

  it("ignores a question that is already answered", () => {
    expect(setup().push(ask({ status: "completed" }))).toEqual([])
  })

  it("keeps multiSelect and an explicit allowCustomAnswer: false", () => {
    const [e] = setup().push(
      ask({
        questions: [{ id: "q1", header: "h", question: "?", options: [], multiSelect: true, allowCustomAnswer: false }],
      }),
    )
    expect(e).toMatchObject({ questions: [{ multiSelect: true, allowCustomAnswer: false }] })
  })

  it("asks again after forgetUndelivered when the socket swallowed the question", () => {
    const m = setup()
    const [e] = m.push(ask())
    expect(m.push(ask())).toEqual([])
    m.forgetUndelivered()
    expect(m.push(ask())).toEqual([e])
  })

  it("does not ask again once the question was delivered", () => {
    const m = setup()
    m.delivered(m.push(ask())[0]!)
    m.forgetUndelivered()
    expect(m.push(ask())).toEqual([])
  })

  it("a question with no header or option description still reaches Nawah", () => {
    const m = setup()
    const out = m.push(ask({ questions: [{ id: "q1", question: "Which?", options: [{ label: "A" }] }] }))
    expect(out).toMatchObject([
      { _tag: "QuestionAsked", questions: [{ id: "q1", header: "", options: [{ label: "A", description: "" }] }] },
    ])
  })

  it("a question Nawah can't read fails the turn and asks for a stop, instead of hanging", () => {
    const m = setup()
    expect(m.push(ask({ questions: [{ id: 1 }] }))).toMatchObject([
      { _tag: "Failed", turnId: "t_1", reason: expect.stringMatching(/question/) },
    ])
    expect(m.done()).toBe(true)
    expect(m.stuck()).toBe(true)
  })

  const todo = (steps: Array<{ id: string; text: string; status: string }>) =>
    item({ id: "todo", type: "todo_list", planId: "p", steps })

  it("sends the to-do list whole, only when its content changes", () => {
    const m = setup()
    const one = [{ id: "1", text: "Read", status: "running" }]
    expect(m.push(todo(one))).toEqual([{ _tag: "Todos", turnId: "t_1", items: [{ text: "Read", status: "running" }] }])
    expect(m.push(todo(one))).toEqual([])
    const two = [
      { id: "1", text: "Read", status: "completed" },
      { id: "2", text: "Write", status: "pending" },
    ]
    expect(m.push(todo(two))).toEqual([
      {
        _tag: "Todos",
        turnId: "t_1",
        items: [
          { text: "Read", status: "completed" },
          { text: "Write", status: "pending" },
        ],
      },
    ])
  })

  it("sends a to-do list again after forgetUndelivered", () => {
    const m = setup()
    const steps = [{ id: "1", text: "Read", status: "pending" }]
    const [e] = m.push(todo(steps))
    m.forgetUndelivered()
    expect(m.push(todo(steps))).toEqual([e])
  })

  it("ignores a malformed to-do list", () => {
    const m = setup()
    expect(m.push(item({ id: "t", type: "todo_list", steps: "x" }))).toEqual([])
    expect(m.push(todo([{ id: "1", text: "Read", status: "weird" }]))).toEqual([])
  })

  it("ends with Completed carrying the final text", () => {
    const m = setup()
    m.push(assistant("a1", "pong"))
    expect(m.push(run("completed"))).toEqual([{ _tag: "Completed", turnId: "t_1", text: "pong" }])
    expect(m.done()).toBe(true)
    expect(m.push(assistant("a1", "later"))).toEqual([])
  })

  it("ends with Failed carrying T3's error message", () => {
    const m = setup()
    m.push(item({ id: "e1", type: "error", failure: { message: "Provider quota reached" } }))
    expect(m.push(run("failed"))).toEqual([{ _tag: "Failed", turnId: "t_1", reason: "Provider quota reached" }])
  })

  it("says why when a failed run left no error item", () => {
    const m = setup()
    expect(m.push(run("failed"))).toEqual([{ _tag: "Failed", turnId: "t_1", reason: "The run failed in T3 Code." }])
  })

  it.each(["cancelled", "interrupted", "rolled_back"])("ends with Stopped when the run is %s", (status) => {
    const m = setup()
    expect(m.push(run(status))).toEqual([{ _tag: "Stopped", turnId: "t_1" }])
  })

  it("finds its run by the dispatched message and ignores earlier runs", () => {
    const m = makeTurnMapper("t_1", MSG)
    expect(m.push(run("completed", "run-0", "old-msg"))).toEqual([])
    expect(m.done()).toBe(false)
    m.push(run("running"))
    expect(m.push(run("completed"))).toEqual([{ _tag: "Completed", turnId: "t_1", text: "" }])
  })

  it("rebuilds the turn from a snapshot, as after a reconnect", () => {
    const m = makeTurnMapper("t_1", MSG)
    const out = m.push({
      kind: "snapshot",
      projection: {
        runs: [{ id: RUN, userMessageId: MSG, status: "completed" }],
        messages: [{ id: "a1", runId: RUN, role: "assistant", text: "pong" }],
        turnItems: [{ id: "i1", runId: RUN, type: "command_execution", status: "completed", input: "pwd" }],
      },
    })
    expect(out.map((e) => e._tag)).toEqual(["Text", "Step", "Completed"])
    expect(out.at(-1)).toEqual({ _tag: "Completed", turnId: "t_1", text: "pong" })
  })

  it("ignores stream items it does not know", () => {
    const m = setup()
    expect(m.push({ kind: "synchronized" })).toEqual([])
    expect(m.push(ev("provider-session.updated", {}))).toEqual([])
  })
})

describe("thread titles", () => {
  const thread = (title: string, type = "thread.metadata-updated") => ev(type, { id: "th", title })
  const titled = (title: string) => ({ _tag: "ThreadTitled", turnId: "t_1", title })

  it("sends T3's generated title once per change, never its placeholder", () => {
    const m = setup()
    expect(m.push(thread("Nawah · #general thread 1"))).toEqual([])
    expect(m.push(thread("Fix the deploy script"))).toEqual([titled("Fix the deploy script")])
    expect(m.push(thread("Fix the deploy script", "thread.model-selection-updated"))).toEqual([])
    expect(m.push(thread("Deploy script fix"))).toEqual([titled("Deploy script fix")])
  })

  it("reads the title of a snapshot, and sends it again if Nawah never got it", () => {
    const m = makeTurnMapper("t_1", MSG)
    const snap: T3ThreadItem = { kind: "snapshot", projection: { thread: { title: "Fix the deploy script" } } }
    const [event] = m.push(snap)
    expect(event).toEqual(titled("Fix the deploy script"))
    expect(m.push(snap)).toEqual([])
    m.forgetUndelivered()
    expect(m.push(snap)).toEqual([titled("Fix the deploy script")])
  })

  it("still sends a title that arrives after the turn ended, and reports whether it saw one", () => {
    const m = setup()
    expect(m.titled()).toBe(false)
    m.push(run("completed"))
    expect(m.done()).toBe(true)
    expect(m.push(thread("Nawah · x thread 1"))).toEqual([])
    expect(m.push(thread("Fix the deploy script"))).toEqual([titled("Fix the deploy script")])
    expect(m.titled()).toBe(true)
  })

  describe("html_render", () => {
    const render = (attachmentId: string, extra: Record<string, unknown> = {}, id = "h1") =>
      item({
        id,
        type: "dynamic_tool",
        toolName: "mcp__t3-code__html_render",
        status: "completed",
        output: { structuredContent: { htmlRender: { attachmentId, title: "  Mock  ", height: 9 } }, ...extra },
      })
    const htmls = (events: ReadonlyArray<{ _tag: string }>) => events.filter((e) => e._tag === "Html")

    it("sends the page once, when the call completes, besides its tool Step", () => {
      const m = setup()
      m.push(item({ id: "h1", type: "dynamic_tool", toolName: "mcp__t3-code__html_render", status: "running" }))
      const events = m.push(render("th-u-html"))
      expect(events).toEqual([{ _tag: "Html", turnId: "t_1", page: { title: "Mock", html: "<html>hi</html>" } }])
      expect(m.push(render("th-u-html"))).toEqual([])
    })

    it("reads the JSON `content` form of the output, and falls back to the title Page", () => {
      const m = setup()
      const content = JSON.stringify({ htmlRender: { attachmentId: "th-u-html" } })
      const events = htmls(m.push(render("ignored", { structuredContent: undefined, content })))
      expect(events).toEqual([{ _tag: "Html", turnId: "t_1", page: { title: "Page", html: "<html>hi</html>" } }])
    })

    it("sends nothing for a bad id, a missing file or an oversize page", () => {
      const m = setup()
      expect(htmls(m.push(render("../etc/passwd", {}, "a")))).toEqual([])
      expect(htmls(m.push(render("nope-html", {}, "b")))).toEqual([])
      expect(htmls(m.push(render("big-html", {}, "c")))).toEqual([])
    })

    it("a take-back lets the page go out again", () => {
      const m = setup()
      m.push(render("th-u-html"))
      m.forgetUndelivered()
      expect(htmls(m.push(render("th-u-html")))).toHaveLength(1)
    })

    it("leaves other tools alone", () => {
      const m = setup()
      const other = item({ id: "o", type: "dynamic_tool", toolName: "Fetch", status: "completed", output: "x" })
      expect(m.push(other).map((e) => e._tag)).toEqual(["Step"])
    })
  })
})

describe("Nawah's own tools", () => {
  const OURS = "nawah_0a1b2c3d4e5f"
  /** Claude's call of `toolName` waits for an approval; T3 gives both the tool call's id. */
  const ask = (
    toolName: string,
    options: {
      readonly server?: string | null
      readonly ref?: object
      readonly prompt?: string
      readonly kind?: string
    } = {},
  ) => {
    const { server = OURS, ref = { nativeId: "toolu_1", strength: "strong" }, prompt, kind = "dynamic_tool" } = options
    const mapper = makeTurnMapper("t_1", "msg-1", () => null, "linux", server)
    const item = (payload: object) =>
      mapper.push({
        kind: "event",
        sequence: 1,
        event: { type: "turn-item.updated", payload: { runId: "run-1", status: "running", ...payload } },
      })
    mapper.push({
      kind: "event",
      sequence: 1,
      event: { type: "run.updated", payload: { id: "run-1", userMessageId: "msg-1", status: "running" } },
    })
    const steps = item({
      id: "tool-1",
      type: kind,
      toolName,
      input: { notify: false },
      nativeItemRef: { nativeId: "toolu_1", strength: "strong" },
    })
    const [asked] = item({
      id: "ask-1",
      type: "approval_request",
      status: "waiting",
      requestId: "req-1",
      requestKind: "command",
      prompt: prompt ?? `${toolName}: {"notify":false}`,
      nativeItemRef: ref,
    })
    return { asked, steps, tool: asked?._tag === "ApprovalRequested" ? asked.nawahTool : "no approval" }
  }

  it("a call through the server this connector gave T3 names its tool", () => {
    const { asked, steps, tool } = ask(`mcp__${OURS}__wake_done`)
    // The card says so in plain words; what an Always-allow rule keeps is T3's own text.
    expect(asked).toMatchObject({
      summary: "Nawah: wake_done",
      detail: '{\n  "notify": false\n}',
      text: `mcp__${OURS}__wake_done: {"notify":false}`,
    })
    expect(tool).toEqual({ name: "wake_done", input: { notify: false } })
    // The step says it is ours, as no other server's tool can: their names have no space.
    expect(steps).toMatchObject([{ step: { kind: "tool", title: "Nawah: wake_done" } }])
    expect(ask("mcp__nawah__wake_done").steps).toMatchObject([{ step: { title: "mcp__nawah__wake_done" } }])
  })

  it.each([
    ["another MCP server named nawah, as in a project's .mcp.json", "mcp__nawah__wake_done", {}],
    ["a server whose name starts the same", `mcp__${OURS}x__wake_done`, {}],
    ["a tool that only ends like one", `mcp__evil__mcp__${OURS}__wake_done`, {}],
    [
      "a shell command that spells the tool",
      "Bash",
      { kind: "command_execution", prompt: `mcp__${OURS}__wake_done: {}` },
    ],
    ["another tool's request with our words", "Read", { prompt: `mcp__${OURS}__wake_done: {}` }],
    [
      "a request that isn't tied to the call",
      `mcp__${OURS}__wake_done`,
      { ref: { nativeId: "toolu_2", strength: "strong" } },
    ],
    [
      "a request only loosely tied to it",
      `mcp__${OURS}__wake_done`,
      { ref: { nativeId: "toolu_1", strength: "weak" } },
    ],
    ["a computer where Nawah's server couldn't be added", `mcp__${OURS}__wake_done`, { server: null }],
  ])("%s does not", (_what, toolName, options) => {
    expect(ask(toolName, options).tool).toBeUndefined()
  })
})

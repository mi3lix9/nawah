import { execFile } from "node:child_process"
import { Effect, Schema } from "effect"

/** The `t3` CLI is missing, or too old to have `t3 thread send`: the connector sends on its socket instead. */
export class ThreadSendUnavailable extends Schema.TaggedError<ThreadSendUnavailable>()("ThreadSendUnavailable", {
  message: Schema.String,
}) {}

export class ThreadSendFailed extends Schema.TaggedError<ThreadSendFailed>()("ThreadSendFailed", {
  message: Schema.String,
}) {}

/**
 * Sends `text` to a T3 thread through T3 Code's MCP tools (`t3_thread_send`) and answers the id T3 gave the message.
 * T3 records it as `createdBy: agent, creationSource: mcp` and tells the thread's agent it came through T3's tools, not
 * from its user typing; a `message.dispatch` on the socket reads as the user's own words.
 */
export type ThreadSend = (
  threadId: string,
  text: string,
) => Effect.Effect<string, ThreadSendUnavailable | ThreadSendFailed>

/** `t3 thread send --json`: `t3_thread_send`'s result, or `answered` when the thread was waiting on a question. */
const SendResult = Schema.fromJsonString(
  Schema.Union([Schema.Struct({ messageId: Schema.String }), Schema.Struct({ delivery: Schema.Literal("answered") })]),
)

/** What `t3 thread send` printed, read as the message's id or why there is none. */
export const readSent = (stdout: string): Effect.Effect<string, ThreadSendFailed> =>
  Schema.decodeUnknownEffect(SendResult)(stdout).pipe(
    Effect.mapError(() => new ThreadSendFailed({ message: "`t3 thread send` printed something unexpected." })),
    Effect.flatMap((sent) =>
      "messageId" in sent
        ? Effect.succeed(sent.messageId)
        : Effect.fail(
            new ThreadSendFailed({
              message: "T3 took the message as the answer to a question the thread was waiting on.",
            }),
          ),
    ),
  )

/**
 * Through the local `t3` CLI: it holds T3's auth, so it can open an MCP session that may message threads in every mode
 * (a session from `t3 auth session issue` may only reach `approval-required` ones). The text goes on stdin, so a long
 * prompt or one that starts with `-` is never read as an argument. `T3CODE_HOME` reaches it from this process.
 */
export const threadSendViaCli: ThreadSend = (threadId, text) =>
  Effect.callback<string, ThreadSendUnavailable | ThreadSendFailed>((resume) => {
    const child = execFile(
      "t3",
      ["thread", "send", "--json", threadId, "-"],
      { timeout: 60_000, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (!err) return resume(readSent(stdout))
        const output = `${stderr}\n${stdout}`
        if ((err as NodeJS.ErrnoException).code === "ENOENT")
          return resume(Effect.fail(new ThreadSendUnavailable({ message: "The `t3` command is not on PATH." })))
        if (/Unknown subcommand/.test(output))
          return resume(Effect.fail(new ThreadSendUnavailable({ message: "This `t3` has no `thread send`." })))
        const why =
          output
            .replace(/^[\s\S]*\nERROR\n/, "")
            .trim()
            .split("\n")[0] || err.message
        resume(Effect.fail(new ThreadSendFailed({ message: `T3 refused the message: ${why}` })))
      },
    )
    child.stdin?.on("error", () => {})
    child.stdin?.end(text)
  })

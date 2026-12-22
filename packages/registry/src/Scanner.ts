import type { BotTemplateManifest } from "@nawah/contracts"
import { parseManifest, readPackage, type ReadTemplate, type TemplateFile } from "@nawah/templates"
import { Clock, Context, Duration, Effect, Layer, Schema, type Scope } from "effect"

/** Real templates take a few milliseconds each; the worst one that can be built takes about a second. */
const REPOSITORY_BUDGET = Duration.seconds(20)

export class ScanError extends Schema.TaggedError<ScanError>()("ScanError", { message: Schema.String }) {}

/** Everything that computes on a stranger's text. */
export interface Scan {
  readonly parse: (manifest: Uint8Array) => Effect.Effect<BotTemplateManifest | null, ScanError>
  readonly read: (files: ReadonlyArray<TemplateFile>) => Effect.Effect<ReadTemplate, ScanError>
}

export const parse = (manifest: Uint8Array) => parseManifest(new TextDecoder().decode(manifest)).manifest
export const read = (files: ReadonlyArray<TemplateFile>) => readPackage(files, { forGallery: true })

/** In this thread, for files that are ours or the author's own. */
export const directScan: Scan = {
  parse: (manifest) => Effect.sync(() => parse(manifest)),
  read: (files) => Effect.sync(() => read(files)),
}

export type ScanRequest =
  | { readonly parse: Uint8Array }
  | { readonly read: ReadonlyArray<TemplateFile> }
  /** Never answered: for testing that a stuck scan is stopped. */
  | { readonly hang: true }

/**
 * Checks a repository's templates in a thread of its own, with a limit on the time they take together. A timer can't
 * interrupt a loop in its own thread, but a thread can be stopped from outside, whatever it is doing.
 */
export class Scanner extends Context.Service<
  Scanner,
  {
    /** One for each repository. Closing the scope stops the thread. */
    readonly open: Effect.Effect<Scan, never, Scope.Scope>
  }
>()("@nawah/registry/Scanner") {
  static readonly layer = Layer.succeed(Scanner, {
    open: Effect.map(openThread(REPOSITORY_BUDGET), (ask): Scan => ({
      parse: (manifest) => ask<BotTemplateManifest | null>({ parse: manifest }),
      read: (files) => ask<ReadTemplate>({ read: files }),
    })),
  })
}

/** Answers a function that asks the thread and waits; once the budget is used up it only fails. */
export function openThread(budget: Duration.Duration) {
  return Effect.map(
    Effect.acquireRelease(
      Effect.sync(() => new Worker(new URL("./scanWorker.ts", import.meta.url))),
      (worker) => Effect.sync(() => worker.terminate()),
    ),
    (worker) => {
      let left = Duration.toMillis(budget)
      return <A>(request: ScanRequest): Effect.Effect<A, ScanError> =>
        Effect.gen(function* () {
          const started = yield* Clock.currentTimeMillis
          const answer = yield* Effect.callback<A, ScanError>((resume) => {
            worker.onmessage = (event) => resume(Effect.succeed(event.data as A))
            worker.onerror = () => resume(Effect.fail(new ScanError({ message: "Checking it failed." })))
            worker.postMessage(request)
          }).pipe(
            Effect.timeoutOrElse({
              duration: Duration.millis(left),
              orElse: () => Effect.fail(new ScanError({ message: "Checking it took too long." })),
            }),
            // A thread that is stuck or broken answers nothing more.
            Effect.tapError(() => Effect.sync(() => void (left = 0))),
          )
          left = Math.max(0, left - ((yield* Clock.currentTimeMillis) - started))
          return answer
        })
    },
  )
}

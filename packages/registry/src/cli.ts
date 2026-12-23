import { TemplateBlocklist } from "@nawah/contracts"
import { Clock, Config, Console, Effect, FileSystem, Layer, Path, Schema } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { FetchHttpClient } from "effect/http"
import { checkFolder } from "./check.ts"
import { GitHub } from "./GitHub.ts"
import { updateGallery } from "./registry.ts"
import { Scanner } from "./Scanner.ts"
import { loadSeeds } from "./seeds.ts"
import { loadGallery, saveGallery } from "./store.ts"

/** The package's own folder. */
const HOME = `${import.meta.dir}/..`

/** Redirects are answered as they are: the GitHub service follows them only on the same host. */
const Http = FetchHttpClient.layer.pipe(
  Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { redirect: "manual", credentials: "omit" })),
)
const GitHubLive = Layer.unwrap(
  Config.option(Config.Redacted("GITHUB_TOKEN")).pipe(Effect.map((token) => GitHub.layer(token))),
).pipe(Layer.provide(Http))

const check = Command.make("check", { folder: Argument.String("folder") }, ({ folder }) =>
  checkFolder(folder).pipe(
    Effect.catchTag("PlatformError", () => Console.error(`${folder} can't be read.`).pipe(Effect.as(false))),
    Effect.tap((ok) => Effect.sync(() => void (process.exitCode = ok ? 0 : 1))),
  ),
).pipe(Command.withDescription("Check the templates in a folder on this computer, as the gallery would"))

const publish = Command.make(
  "publish",
  {
    out: Argument.String("out"),
    repository: Flag.String("repository").pipe(
      Flag.withDescription("The GitHub repository Nawah's own templates are in"),
      Flag.withDefault("mi3lix9/nawah"),
    ),
    commit: Flag.String("commit").pipe(Flag.withDescription("The commit this runs at")),
  },
  Effect.fn("cli.publish")(function* ({ out, repository, commit }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const now = yield* Clock.currentTimeMillis
    // Fails when it can't be read: publishing without it would list again what was taken down.
    const blocklist = yield* fs
      .readFileString(path.join(HOME, "blocklist.json"))
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(TemplateBlocklist))))
    const previous = yield* loadGallery(out)
    const seeds = yield* loadSeeds({
      folder: path.join(HOME, "seed"),
      ownRepository: repository,
      commit,
      now,
      previous: previous.templates,
    })
    const gallery = yield* updateGallery({ previous, seeds, blocklist, ownRepository: repository })
    yield* saveGallery(out, gallery, blocklist, now)
    yield* Console.log(
      `${gallery.templates.length} templates (${seeds.length} seeds) from ${gallery.repositories.length} repositories; ${gallery.rejected.length} rejected.`,
    )
  }),
).pipe(
  Command.withDescription("Search GitHub and write the gallery to a folder, starting from what is there"),
  Command.provide(Layer.merge(GitHubLive, Scanner.layer)),
)

export const cli = Command.make("registry").pipe(
  Command.withSubcommands([check, publish]),
  Command.run({ version: "0.0.0" }),
)

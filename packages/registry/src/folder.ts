import type { TemplateEntry } from "@nawah/templates"
import { Effect, FileSystem, Path } from "effect"

const SKIP = new Set([".git", "node_modules"])

/** Every file under a folder with `/` between the parts, without following links: a link is listed as one. */
export const listFolder = Effect.fn("listFolder")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const entries: Array<TemplateEntry> = []
  const walk = (folder: string): Effect.Effect<void, Effect.Error<ReturnType<typeof fs.stat>>> =>
    Effect.gen(function* () {
      for (const name of (yield* fs.readDirectory(path.join(root, folder))).sort()) {
        if (SKIP.has(name)) continue
        const relative = folder === "" ? name : `${folder}/${name}`
        const full = path.join(root, relative)
        const link = yield* fs.readLink(full).pipe(
          Effect.as(true),
          Effect.orElseSucceed(() => false),
        )
        if (link) {
          entries.push({ path: relative, link })
          continue
        }
        const info = yield* fs.stat(full)
        if (info.type === "Directory") yield* walk(relative)
        else entries.push({ path: relative, size: Number(info.size) })
      }
    })
  yield* walk("")
  return entries
})

import type { TemplateFinding } from "@nawah/contracts"
import { Console, Effect, FileSystem, Path } from "effect"
import { listFolder } from "./folder.ts"
import { templateFolders } from "@nawah/templates"
import { readTemplate } from "./readTemplate.ts"
import { directScan } from "./Scanner.ts"

/** Reads one template from a folder on this computer, as the gallery reads it from GitHub. */
export const readFolder = Effect.fn("readFolder")(function* (folder: string, options: { readonly own: boolean }) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const entries = yield* listFolder(folder)
  return yield* readTemplate({
    ...options,
    scan: directScan,
    list: () => Effect.succeed(entries),
    read: (file) => fs.readFile(path.join(folder, file)),
  })
})

/** Without the control characters a terminal would act on. */
// oxlint-disable-next-line no-control-regex
const plain = (text: string) => text.replaceAll(/[\u0000-\u001f\u007f-\u009f]/g, "?")

const describe = ({ level, message, file, line, field }: TemplateFinding) => {
  const where = [file === null ? "" : line === null ? file : `${file}:${line}`, field ?? ""].filter((s) => s !== "")
  return plain(`  ${level === "error" ? "✗" : "!"} ${where.length === 0 ? "" : `${where.join(" · ")}  `}${message}`)
}

/** Checks every template in a folder, prints what the gallery would say and answers whether it would list them all. */
export const checkFolder = Effect.fn("checkFolder")(function* (root: string) {
  const path = yield* Path.Path
  const folders = templateFolders(yield* listFolder(root))
  if (folders.length === 0) {
    yield* Console.log(`There is no nawah-bot.json in ${plain(root)}.`)
    return false
  }
  let ok = true
  for (const folder of folders) {
    const checked = yield* readFolder(path.join(root, folder), { own: false })
    const findings = checked.package === null ? checked.findings : checked.warnings
    const verdict = checked.package === null ? "✗ won't be listed" : `✓ ${checked.package.name}`
    yield* Console.log(plain(`${folder === "" ? "." : folder}  ${verdict}`))
    for (const finding of findings) yield* Console.log(describe(finding))
    if (checked.package === null) ok = false
  }
  return ok
})

/**
 * Makes the npm package `nawah-connector` in `dist/npm`: one JavaScript file for Node and Bun, and nothing of this
 * workspace. `bun run build:npm`, then `npm pack ./dist/npm` to look at it. Publishing: docs/13-publish-the-connector.md.
 */
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { CONNECTOR_PACKAGE } from "@nawah/contracts"
import pkg from "../package.json" with { type: "json" }
import { MIN_NODE } from "../src/nodeVersion.ts"

const root = join(import.meta.dirname, "..")
const out = join(root, "dist", "npm")
const FILE = "nawah-connector.mjs"

/** The package folder a bundled file came from, or null for a file of this workspace. */
const packageOf = (input: string) => /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input)?.[1] ?? null

const licences = async (inputs: ReadonlyArray<string>) => {
  const dirs = [...new Set(inputs.map(packageOf).filter((dir) => dir !== null))].sort()
  const texts = await Promise.all(
    dirs.map(async (dir) => {
      const { name, version, license } = (await Bun.file(join(dir, "package.json")).json()) as Record<string, string>
      const [file] = await Array.fromAsync(new Bun.Glob("{LICENSE,LICENCE,license}*").scan(dir))
      // Its licence asks to be passed on, so a package without one must not go out unnoticed.
      if (file === undefined) throw new Error(`${name} has no licence file in ${dir}`)
      return `${name} ${version} (${license})\n\n${(await readFile(join(dir, file), "utf8")).trim()}\n`
    }),
  )
  return `nawah-connector contains code of these packages.\n\n${texts.join(`\n${"-".repeat(80)}\n\n`)}`
}

const built = await Bun.build({
  entrypoints: [join(root, "src", "bin.ts")],
  target: "node",
  format: "esm",
  metafile: true,
})
const code = await built.outputs[0]!.text()
// Not minified: anybody can read what gets this much access to their computer.
const runnable = code.replace(/^#!.*\n(\/\/ @bun.*\n)?/, "#!/usr/bin/env node\n")
if (!runnable.startsWith("#!/usr/bin/env node\n")) throw new Error("The bundle has no #! line")
const used = Object.values(built.metafile!.outputs).flatMap((output) =>
  Object.entries(output.inputs).flatMap(([path, { bytesInOutput }]) => (bytesInOutput > 0 ? [resolve(path)] : [])),
)

// The page in the repo starts with a warning that is only for its readers there.
const page = (await readFile(join(root, "npm", "README.md"), "utf8")).replace(
  /^<!-- repo only -->[\s\S]*?<!-- end -->\n/,
  "",
)
if (!page.startsWith("# ")) throw new Error("npm/README.md must start with its title")

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
const manifest = {
  name: CONNECTOR_PACKAGE,
  version: pkg.version,
  description: "Connects this computer's T3 Code to a Nawah server, so your Nawah Bots can work on it.",
  keywords: ["nawah", "t3-code", "agents", "bots", "chat"],
  license: "MIT",
  homepage: "https://github.com/mi3lix9/nawah#readme",
  bugs: "https://github.com/mi3lix9/nawah/issues",
  repository: { type: "git", url: "git+https://github.com/mi3lix9/nawah.git", directory: "packages/connector" },
  type: "module",
  bin: { [CONNECTOR_PACKAGE]: FILE },
  files: [FILE, "THIRD_PARTY_LICENSES"],
  engines: { node: `>=${MIN_NODE}` },
}
await Promise.all([
  writeFile(join(out, FILE), runnable, { mode: 0o755 }),
  writeFile(join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`),
  writeFile(join(out, "THIRD_PARTY_LICENSES"), await licences(used)),
  writeFile(join(out, "README.md"), page),
  copyFile(join(dirname(dirname(root)), "LICENSE"), join(out, "LICENSE")),
])
console.log(`${manifest.name} ${manifest.version} is in ${out}`)

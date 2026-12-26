// `bun run lint`: no colors, type sizes, radii, durations, easing curves or bare springs written in src instead of a
// token. Files from before the rebuild are in tokens-allowed.json with how many they have; a number only goes down.
//
//   bun apps/one/scripts/tokens-check.ts            check
//   bun apps/one/scripts/tokens-check.ts --update   lower the numbers of files that got better
import { compare, type Counts, findRaw, lowered } from "./tokenRules.ts"

// The app's types are One's, for code that runs on every platform; this script runs in Bun only.
declare const process: { readonly argv: ReadonlyArray<string>; exit(code: number): never }
declare const Bun: {
  Glob: new (pattern: string) => { scanSync(options: { cwd: string }): Iterable<string> }
  file(path: string): { text(): Promise<string>; json(): Promise<Counts> }
  write(path: string, text: string): Promise<number>
}

const app = `${(import.meta as unknown as { readonly dir: string }).dir}/../`
const list = `${app}scripts/tokens-allowed.json`

const files = [...new Bun.Glob("src/**/*.{ts,tsx,css}").scanSync({ cwd: app })].sort()
const findings = new Map(
  await Promise.all(files.map(async (f) => [f, findRaw(f, await Bun.file(app + f).text())] as const)),
)
const found: Counts = Object.fromEntries([...findings].filter(([, x]) => x.length > 0).map(([f, x]) => [f, x.length]))
let allowed: Counts = await Bun.file(list).json()

if (process.argv.includes("--update")) {
  allowed = lowered(found, allowed)
  await Bun.write(list, `${JSON.stringify(allowed, null, 2)}\n`)
}

const { over, under } = compare(found, allowed)
for (const f of over) {
  console.error(`apps/one/${f}: ${found[f]} raw values, ${allowed[f] ?? 0} allowed`)
  for (const x of findings.get(f)!) console.error(`  apps/one/${f}:${x.line}  ${x.found}  →  ${x.use}`)
}
if (under.length > 0) {
  console.error("Fewer raw values than allowed. Lower the numbers: bun apps/one/scripts/tokens-check.ts --update")
  for (const f of under) console.error(`  apps/one/${f}: ${found[f] ?? 0}, ${allowed[f]} allowed`)
}
if (over.length + under.length > 0) process.exit(1)
const left = Object.values(allowed).reduce((a, b) => a + b, 0)
console.log(`tokens-check: ok, ${left} raw values left in ${Object.keys(allowed).length} files`)

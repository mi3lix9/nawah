// `bun run lint`: no colors, type sizes, radii, durations, easing curves or bare springs written in src instead of a
// token. What stays is in tokens-allowed.json, per file: how many and why; a number only goes down.
//
//   bun apps/one/scripts/tokens-check.ts            check
//   bun apps/one/scripts/tokens-check.ts --update   lower the numbers of files that got better
import { compare, type Counts, findRaw, lowered } from "./tokenRules.ts"

// The app's types are One's, for code that runs on every platform; this script runs in Bun only.
declare const process: { readonly argv: ReadonlyArray<string>; exit(code: number): never }
declare const Bun: {
  Glob: new (pattern: string) => { scanSync(options: { cwd: string }): Iterable<string> }
  file(path: string): { text(): Promise<string>; json(): Promise<Allowed> }
  write(path: string, text: string): Promise<number>
}

/** Each file's number, and why those stay. */
type Allowed = Readonly<Record<string, readonly [count: number, why: string]>>

const app = `${(import.meta as unknown as { readonly dir: string }).dir}/../`
const list = `${app}scripts/tokens-allowed.json`

const files = [...new Bun.Glob("src/**/*.{ts,tsx,css}").scanSync({ cwd: app })].sort()
const findings = new Map(
  await Promise.all(files.map(async (f) => [f, findRaw(f, await Bun.file(app + f).text())] as const)),
)
const found: Counts = Object.fromEntries([...findings].filter(([, x]) => x.length > 0).map(([f, x]) => [f, x.length]))
const kept: Allowed = await Bun.file(list).json()
let allowed: Counts = Object.fromEntries(Object.entries(kept).map(([f, [n]]) => [f, n]))

if (process.argv.includes("--update")) {
  allowed = lowered(found, allowed)
  const out: Allowed = Object.fromEntries(Object.entries(allowed).map(([f, n]) => [f, [n, kept[f]![1]] as const]))
  await Bun.write(list, `${JSON.stringify(out, null, 2)}\n`)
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

// "Always allow similar" (specs/bot-model/SPEC.md §1): the prefix rule of a single simple command. It fails closed:
// only the programs, subcommands and options listed here, and any character a shell could act on means there is no
// rule, so the owner is asked. Everything listed only reads, inside the working folder, or runs a named package script.

/** Programs that read: the short options each may have. The rule is the program. */
const READERS: Readonly<Record<string, string>> = {
  cat: "n",
  grep: "0123456789ABCEFHchilnorvw",
  head: "0123456789cn",
  ls: "1AFRSadhlrt",
  pwd: "",
  tail: "0123456789cn",
  wc: "clmw",
}

/** git subcommands that read, with the options each may have. The rule is both words. */
const GIT: Readonly<Record<string, { readonly short: string; readonly long: ReadonlyArray<string> }>> = {
  blame: { short: "", long: [] },
  diff: { short: "", long: ["--cached", "--name-only", "--name-status", "--numstat", "--staged", "--stat"] },
  log: {
    short: "0123456789np",
    long: ["--all", "--decorate", "--graph", "--name-only", "--name-status", "--oneline", "--stat"],
  },
  "ls-files": { short: "", long: [] },
  show: { short: "", long: ["--name-only", "--name-status", "--oneline", "--stat"] },
  status: { short: "bs", long: ["--branch", "--porcelain", "--short"] },
}

/** `<program> run <script>`, with nothing after it: the script would get it. The rule is all three words. */
const RUNNERS = ["bun", "npm", "pnpm", "yarn"]
/** The usual script names. Any other word may be a program: these runners start one when there is no such script. */
const SCRIPT = /^(build|check|format|lint|test|typecheck)(:[a-z0-9_-]+)*$/

/** Shell control and expansion, on any system's shell, and every control or invisible character. Refused even in quotes. */
const SHELL = /[;&|<>`$\\%^!]|[\p{C}\p{Zl}\p{Zp}]|(?! )\p{Zs}/u
/** Also special outside quotes: globs, braces, groups, home folders and comments. */
const BARE = /[*?[\]{}()~#]/

/** The words of one simple command as a shell would split them, or null when that isn't certain. */
const parseCommand = (command: string): ReadonlyArray<string> | null => {
  const text = command.replaceAll("\t", " ").trim()
  if (text === "" || SHELL.test(text)) return null
  const words: Array<string> = []
  let word: string | null = null
  let quote: string | null = null
  for (const c of text) {
    if (quote !== null) {
      if (c === quote) quote = null
      else word += c
    } else if (c === "'" || c === '"') {
      quote = c
      word ??= ""
    } else if (c === " ") {
      if (word !== null) words.push(word)
      word = null
    } else if (BARE.test(c)) return null
    else word = (word ?? "") + c
  }
  if (quote !== null) return null
  if (word !== null) words.push(word)
  return words
}

/** A name, a revision or a path that stays in the working folder. */
const staysInside = (word: string) => word !== "" && !/^[/~:]/.test(word) && !word.split(/[/:]/).includes("..")

const allListed = (words: ReadonlyArray<string>, short: string, long: ReadonlyArray<string>) =>
  words.every((word) =>
    word.startsWith("--")
      ? word === "--" || long.includes(word)
      : word.startsWith("-")
        ? word.length > 1 && Array.from(word.slice(1)).every((letter) => short.includes(letter))
        : staysInside(word),
  )

/**
 * The prefix rule that covers `command` ("git status", "bun run test", "ls"), or null when none may. It both makes a
 * rule and matches one: a rule covers a command when this answers the rule itself.
 */
export const commandPrefix = (command: string): string | null => {
  const [program, ...args] = parseCommand(command) ?? []
  if (program === undefined) return null
  if (Object.hasOwn(READERS, program)) return allListed(args, READERS[program]!, []) ? program : null
  const [sub = "", ...rest] = args
  if (program === "git" && Object.hasOwn(GIT, sub))
    return allListed(rest, GIT[sub]!.short, GIT[sub]!.long) ? `git ${sub}` : null
  if (RUNNERS.includes(program) && sub === "run" && rest.length === 1 && SCRIPT.test(rest[0]!))
    return `${program} run ${rest[0]}`
  return null
}

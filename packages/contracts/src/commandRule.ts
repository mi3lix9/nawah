// "Always allow similar" (specs/bot-model/SPEC.md §1): the prefix rule of a single simple command. It fails closed:
// only known programs and subcommands, and any character a shell could act on means there is no rule, so the owner is asked.

/** Programs whose rule is the program alone. */
const PLAIN = new Set("cat du df file grep head ls oxlint pwd rg stat tail tsc wc which".split(" "))

/** Programs whose first word says what they do, with the ones that may have a rule: the rule is both words. */
const SUBCOMMANDS: Readonly<Record<string, string>> = {
  bun: "add build install outdated run test why",
  cargo: "build check clippy fmt test",
  docker: "images logs ps",
  dotnet: "build test",
  git: "add blame branch checkout cherry-pick commit describe diff fetch log ls-files merge pull push reset restore rev-parse revert show stash status switch tag worktree",
  npm: "ci install ls outdated run test view",
  pnpm: "add install list outdated run test why",
  turbo: "run",
  yarn: "add install run test",
}

/** Options with which an otherwise plain command runs a program or writes a file. git takes any unique start of one. */
const RISKY_OPTIONS = [
  "--compress-program",
  "--exec",
  "--ext-diff",
  "--open-files-in-pager",
  "--output",
  "--pre",
  "--receive-pack",
  "--upload-pack",
]
const isRisky = (word: string) => {
  const name = word.split("=")[0]!
  return word.startsWith("-O") || (name.length > 2 && RISKY_OPTIONS.some((o) => o.startsWith(name)))
}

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

/**
 * The prefix rule that covers `command` ("git status", "ls"), or null when none may. It both makes a rule and matches
 * one: a rule covers a command when this answers the rule itself.
 */
export const commandPrefix = (command: string): string | null => {
  const words = parseCommand(command)
  if (words === null) return null
  const [program = "", sub = ""] = words
  if (words.slice(1).some(isRisky)) return null
  if (PLAIN.has(program)) return program
  return Object.hasOwn(SUBCOMMANDS, program) && SUBCOMMANDS[program]!.split(" ").includes(sub)
    ? `${program} ${sub}`
    : null
}

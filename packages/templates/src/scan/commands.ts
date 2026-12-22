// Code in a template: script files, commands an agent runs while loading a skill, and downloads piped into a shell.

const SCRIPT_EXTENSIONS = new Set(
  (
    "sh bash zsh fish ksh csh command ps1 psm1 bat cmd vbs wsf py pyw rb pl pm php js mjs cjs jsx ts mts cts tsx lua " +
    "tcl awk go rs c cc cpp h hpp java kt kts swift scala cs fs ex exs clj r jl nim zig applescript scpt sql " +
    "exe dll so dylib jar class wasm bin app deb rpm msi pkg dmg apk"
  ).split(" "),
)
const SCRIPT_NAMES = new Set(["makefile", "dockerfile", "rakefile", "gemfile", "justfile", "procfile", "package.json"])

export const isScriptFile = (path: string, text: string): boolean => {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase()
  const dot = name.lastIndexOf(".")
  return text.startsWith("#!") || SCRIPT_NAMES.has(name) || (dot >= 0 && SCRIPT_EXTENSIONS.has(name.slice(dot + 1)))
}

/** `` !`command` `` runs while Claude Code loads a skill, before the agent reads it. */
export const runsOnLoad = (line: string): boolean => {
  for (let at = line.indexOf("!`"); at >= 0; at = line.indexOf("!`", at + 2)) {
    const before = at === 0 ? " " : line[at - 1]!
    if (" \t(:*-|".includes(before) && line.indexOf("`", at + 2) > at + 2) return true
  }
  return line.trimStart().startsWith("```!")
}

const DOWNLOADERS = new Set(["curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod", "fetch"])
const SHELLS = new Set(
  "sh bash zsh dash ksh fish ash python python2 python3 node bun deno perl ruby php iex invoke-expression pwsh powershell".split(
    " ",
  ),
)
const PREFIXES = new Set(["sudo", "env", "exec", "nohup", "command", "doas"])

const program = (word: string) => {
  const bare = word.slice(word.lastIndexOf("/") + 1).toLowerCase()
  return bare.endsWith(".exe") ? bare.slice(0, -4) : bare
}

/** Words of a command line, with `|`, `;`, `&`, `(`, `$(` and `<(` as their own words. */
const words = (line: string): ReadonlyArray<string> => {
  const out: Array<string> = []
  let word = ""
  const flush = () => {
    if (word !== "") out.push(word)
    word = ""
  }
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (c === " " || c === "\t" || "\"'`>".includes(c)) flush()
    else if ((c === "$" || c === "<") && line[i + 1] === "(") {
      flush()
      out.push("$(")
      i++
    } else if ("|;&()<".includes(c)) {
      flush()
      out.push(c)
    } else word += c
  }
  flush()
  return out
}

/** `curl … | sh`, `bash <(curl …)`, `sh -c "$(curl …)"`, `iex (iwr …)`: runs whatever the address answers today. */
export const pipesDownloadToShell = (line: string): boolean => {
  let shell = false
  let opened = false
  let downloading = false
  // A bare "curl" in a table isn't a command: it needs an address or an option.
  let address = false
  let piped = false
  for (const word of words(line)) {
    if (word === ";" || word === "&") {
      shell = opened = downloading = address = piped = false
      continue
    }
    if (word === "|") {
      piped = downloading && address
      continue
    }
    if (word === "$(" || word === "(") {
      opened = shell
      continue
    }
    const name = program(word)
    if (piped) {
      if (SHELLS.has(name)) return true
      if (!PREFIXES.has(name) && !word.startsWith("-") && !word.includes("=")) piped = false
      continue
    }
    if (DOWNLOADERS.has(name)) {
      if (opened) return true
      downloading = true
      address = false
    } else if (downloading && (word.includes(".") || word.includes("/") || word.includes("$") || word.startsWith("-")))
      address = true
    if (SHELLS.has(name) || name === "eval" || name === "source") shell = true
    if (opened && !PREFIXES.has(name)) opened = false
  }
  return false
}

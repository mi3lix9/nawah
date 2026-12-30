import { type ChildProcess, execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { win32 } from "node:path"

export interface T3Command {
  readonly file: string
  readonly args: ReadonlyArray<string>
  readonly shell: boolean
}

/**
 * How to start the `t3` CLI; null: it is not on PATH. On Windows npm installs it as `t3.cmd`, which Node only runs through
 * the shell. Nothing is escaped there: an argument that would need it is refused (they are ids and our own words).
 */
export const t3Command = (
  args: ReadonlyArray<string>,
  platform: string = process.platform,
  path: string = process.env.PATH ?? "",
  exists: (file: string) => boolean = existsSync,
): T3Command | null => {
  if (platform !== "win32") return { file: "t3", args, shell: false }
  const file = path
    .split(";")
    .filter((dir) => win32.isAbsolute(dir))
    .flatMap((dir) => ["t3.exe", "t3.cmd"].map((name) => win32.join(dir, name)))
    .find(exists)
  if (file === undefined) return null
  if (file.endsWith(".exe")) return { file, args, shell: false }
  // Inside double quotes only these two still mean something to cmd.exe.
  const unsafe = /["%]/.test(file) ? file : args.find((word) => !/^[\w:., @-]+$/.test(word))
  if (unsafe !== undefined) throw new Error(`Cannot pass ${JSON.stringify(unsafe)} to t3.cmd.`)
  return { file: `"${file}"`, args: args.map((arg) => `"${arg}"`), shell: true }
}

/** `execFile("t3", …)` that also works on Windows; a missing CLI is `ENOENT` in `done`, as it is there. */
export const execT3 = (
  args: ReadonlyArray<string>,
  options: { readonly timeout: number; readonly maxBuffer?: number },
  done: (error: Error | null, stdout: string, stderr: string) => void,
): ChildProcess | null => {
  let command: T3Command | null
  try {
    command = t3Command(args)
  } catch (e) {
    done(e as Error, "", "")
    return null
  }
  if (command === null) {
    done(Object.assign(new Error("t3 is not on PATH"), { code: "ENOENT" }), "", "")
    return null
  }
  return execFile(command.file, [...command.args], { ...options, shell: command.shell, windowsHide: true }, done)
}

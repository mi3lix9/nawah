import { mkdtemp, readFile, writeFile, mkdir, readdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "@effect/vitest"
import { nodeTooOld } from "../src/nodeVersion.ts"
import { stableScript } from "../src/stableScript.ts"
import { t3Command } from "../src/t3/t3Cli.ts"

describe("the Node it runs on", () => {
  it("refuses one without a global WebSocket, and says what to do", () => {
    expect(nodeTooOld("20.19.0")).toContain("needs Node 22 or later; this is Node 20.19.0")
    expect(["22.0.0", "24.1.0"].map(nodeTooOld)).toEqual([null, null])
  })
})

describe("the script T3 and the service start later", () => {
  const install = async (folder: string) => {
    const root = await mkdtemp(join(tmpdir(), "nawah-connector-"))
    await mkdir(join(root, folder), { recursive: true })
    const script = join(root, folder, "nawah-connector.mjs")
    await writeFile(script, "// v2")
    return { script, copy: join(root, "config", "nawah-connector.mjs"), config: join(root, "config") }
  }
  it.each([
    "_npx/ab12/node_modules/.bin",
    "bunx-1000-nawah-connector@latest/node_modules/.bin",
    ".bunx-1000/nawah-connector@latest/node_modules/.bin",
    "dlx-123/bin",
  ])("is a copy when it runs from %s", async (folder) => {
    const { script, copy, config } = await install(folder)
    expect(await stableScript(script, copy)).toBe(copy)
    expect(await stableScript(script, copy)).toBe(copy)
    expect(await readFile(copy, "utf8")).toBe("// v2")
    expect(await readdir(config)).toEqual(["nawah-connector.mjs"])
  })
  it("is the script itself anywhere else", async () => {
    const { script, copy } = await install("lib/node_modules/nawah-connector")
    expect(await stableScript(script, copy)).toBe(script)
  })
})

describe("starting the t3 CLI", () => {
  const PATH = "relative;C:\\Users\\Zoë A\\npm;C:\\T3"
  const having = (file: string) => (path: string) => path === file
  it("is `t3` as it is, but on Windows the .exe, or npm's .cmd through the shell", () => {
    expect(t3Command(["a b"], "linux")).toEqual({ file: "t3", args: ["a b"], shell: false })
    expect(t3Command(["a b"], "win32", PATH, having("C:\\T3\\t3.exe"))).toEqual({
      file: "C:\\T3\\t3.exe",
      args: ["a b"],
      shell: false,
    })
    expect(t3Command(["--label", "Nawah connector"], "win32", PATH, having("C:\\Users\\Zoë A\\npm\\t3.cmd"))).toEqual({
      file: '"C:\\Users\\Zoë A\\npm\\t3.cmd"',
      args: ['"--label"', '"Nawah connector"'],
      shell: true,
    })
    expect(t3Command([], "win32", PATH, () => false)).toBeNull()
  })
  it("never hands the Windows shell a word it could read as more than a word", () => {
    for (const bad of ['a" & calc', "%PATH%", "a|b", "a\nb", "a&b", "^"])
      expect(() => t3Command([bad], "win32", PATH, having("C:\\T3\\t3.cmd"))).toThrow("Cannot pass")
  })
})

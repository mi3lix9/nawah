import { describe, expect, it } from "vitest"
import { commandPrefix } from "../src/index.ts"

describe("commandPrefix", () => {
  it("is the program, with its subcommand when it has them", () => {
    expect(commandPrefix("git status")).toBe("git status")
    expect(commandPrefix("  git   status --short ")).toBe("git status")
    expect(commandPrefix("bun run typecheck")).toBe("bun run typecheck")
    expect(commandPrefix("pnpm run test:unit")).toBe("pnpm run test:unit")
    expect(commandPrefix("git log --oneline -5 main..HEAD -- src")).toBe("git log")
    expect(commandPrefix("git show HEAD:src/a.ts")).toBe("git show")
    expect(commandPrefix("grep -rn needle src")).toBe("grep")
    expect(commandPrefix("head -n 20 README.md")).toBe("head")
    expect(commandPrefix("ls -la src")).toBe("ls")
  })

  it("compares words, not text", () => {
    expect(commandPrefix(`"git" 'status'`)).toBe("git status")
    expect(commandPrefix(`gi"t" status`)).toBe("git status")
    expect(commandPrefix(`"git status" x`)).toBeNull()
    expect(commandPrefix("git statusx")).toBeNull()
    expect(commandPrefix(`cat "a (copy).md"`)).toBe("cat")
    expect(commandPrefix(`cat "--x"`)).toBeNull()
  })

  it.each([
    "git status; rm -rf ~",
    "git status && rm x",
    "git status & rm x",
    "git status | sh",
    "git status > ~/.bashrc",
    "git status < x",
    "git status `id`",
    "git status $(id)",
    "git status ${IFS}x",
    "git status $HOME",
    "git status\nrm -rf ~",
    "git status\r\nrm x",
    "git status\u2028rm x",
    "git status\0",
    `cat "$(id)"`,
    `cat 'a; b'`,
    "git status \\; rm",
    "git status 'open",
    `git status "open`,
    "git status *",
    "git status {a,b}",
    "git status ~/x",
    "git status # x",
    "git status %PATH%",
    "git\u00a0status",
    "(git status)",
  ])("has no rule for %j", (command) => expect(commandPrefix(command)).toBeNull())

  it.each([
    "sh -c ls",
    "bash x.sh",
    "zsh",
    "pwsh x",
    "python -c x",
    "python3 x.py",
    "node -e x",
    "ruby -e x",
    "perl -e x",
    "sudo ls",
    "env ls",
    "xargs ls",
    "rm x",
    "curl x",
    "wget x",
    "npx x",
    "bun x thing",
    "bun -e x",
    "bun x.ts",
    "npm exec x",
    "docker run x",
    "git -c core.pager=x status",
    "git config core.pager x",
    "git fetch --upload-pack=x",
    "git fetch --upload-pa x",
    "git diff --output=x",
    "git diff --ext-diff",
    "rg --pre x y",
    "FOO=1 git status",
    "/tmp/git status",
    "./ls",
    "GIT status",
    "constructor x",
    "Allow running git status",
    "git",
    "",
    // The security review's reproductions.
    "bun run bash -c 'id'",
    "bun run ./evil.ts",
    "bun run evil.ts",
    "bun run bash",
    "bun run node",
    "bun run",
    "bun run test --preload=./evil.ts",
    "bun run --bun test",
    "bun test --preload=./evil.ts",
    "npm test --script-shell=./x.sh",
    "npm run test --script-shell=./x.sh",
    "rg --hostname-bin ./x.sh y",
    "cargo build --config 'build.rustc-wrapper=x'",
    "pnpm run bash -c id",
    "yarn run bash -c id",
    "bun add --trust evil",
    "bun install",
    "oxlint -c evil.json --fix",
    "tsc --outDir /tmp/x",
    // Outside the working folder, or a file named by an option.
    "cat /etc/passwd",
    "cat ../secret",
    "cat src/../../secret",
    "cat '~/x'",
    "ls /",
    "grep -f patterns src",
    "grep --file=/etc/passwd x",
    "tail -f log",
    "git show :/x",
    "git show HEAD:../x",
    "git diff --no-index a b",
    "git log --output=x",
    "git status --ignored",
    "git commit -m x",
    "git push",
    "cat -",
  ])("offers none for %j", (command) => expect(commandPrefix(command)).toBeNull())
})

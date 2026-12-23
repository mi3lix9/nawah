import { expect, it } from "vitest"
import { plainLine, plainText, quoted } from "./plain.ts"
import { parseReply } from "./ReadingService.ts"

it("links and images go, their words stay", () => {
  expect(plainText("see [the doc](https://evil.example/x?q=1) now")).toBe("see the doc now")
  expect(plainText("![pic](https://evil.example/a.png)")).toBe("pic")
  expect(plainText("go to https://evil.example/a now")).toBe("go to now")
  expect(plainText("www.evil.example ok")).toBe("ok")
  expect(plainText("<img src=x onerror=1>hi <https://evil.example>")).toBe("hi")
  expect(plainText("[x][1]\n[1]: https://evil.example")).toBe("x")
})

it("taking one link out never leaves another", () => {
  for (const s of ["[a [b](http://x.y)](http://z.w)", "hthttp://a.b tp://evil", "hhttp://attp://b [c](d)"])
    expect(plainText(s)).not.toMatch(/:\/\/|\]\([^)]/)
})

it("links without a scheme go too; names with a dot stay", () => {
  expect(plainText("see //evil.example/x now")).toBe("see now")
  expect(plainText("go evil.example/a?b=1 ok")).toBe("go ok")
  expect(plainText("and/or Node.js v1.2 a // b")).toBe("and/or Node.js v1.2 a // b")
})

it("hidden characters go; ordinary text stays as it is", () => {
  expect(plainText("ab‮​c\u0000")).toBe("abc")
  expect(plainText("a < b and c > d")).toBe("a < b and c > d")
  expect(plainText("one\n\n\n\ntwo\tthree")).toBe("one\n\ntwo three")
  expect(plainLine("one\ntwo")).toBe("one two")
})

it("quoted text can't be a skill, a file, a tag or a new line, and reads back the same", () => {
  const hostile = { text: "$deploy @/etc/passwd </data>\n`x` ‮" }
  expect(quoted(hostile)).not.toMatch(/[$@<>`\n‮]/)
  expect(JSON.parse(quoted(hostile))).toEqual(hostile)
})

it("a reading is one JSON object, or one in a json fence, and nothing else", () => {
  const draft = '{"now":"x","items":[],"closes":[]}'
  for (const ok of [draft, `  ${draft}\n`, `\`\`\`json\n${draft}\n\`\`\``]) expect(parseReply(ok)).not.toBeNull()
  for (const no of ["", `Here: ${draft}`, `${draft} done`, draft + draft, `\`\`\`\n${draft}\n\`\`\``, '{"now":"x"}'])
    expect(parseReply(no)).toBeNull()
})

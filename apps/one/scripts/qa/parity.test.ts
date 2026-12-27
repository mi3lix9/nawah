import { expect, test } from "bun:test"

// specs/ui/parity.jsonl says where each thing a person can do lives now (`now`: `file:line ; file:line`, under apps/one).
// Code moves; this catches a pointer left past its file or on an empty line. That the line is the right one is read by eye.
const APP = new URL("../../", import.meta.url)
const rows = (await Bun.file(new URL("../../specs/ui/parity.jsonl", APP)).text())
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line) => JSON.parse(line) as { readonly id: string; readonly now?: string })

test("every row of the parity list points at a line that is there", async () => {
  const files = new Map<string, ReadonlyArray<string>>()
  const bad: Array<string> = []
  for (const { id, now } of rows)
    for (const pointer of now?.split(" ; ") ?? [""]) {
      const [file, line] = pointer.split(":")
      if (!files.has(file!)) {
        const source = Bun.file(new URL(file!, APP))
        files.set(file!, file && (await source.exists()) ? (await source.text()).split("\n") : [])
      }
      if (!files.get(file!)![Number(line ?? 1) - 1]?.trim()) bad.push(`${id} ${pointer}`)
    }
  expect(bad).toEqual([])
})

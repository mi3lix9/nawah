import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import { fileOf, keepFile, releaseFiles } from "./files.ts"

describe("releaseFiles", () => {
  afterEach(() => vi.restoreAllMocks())
  it("forgets the files and revokes their object URLs, skipping a blank one", () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const a = keepFile(new File(["x"], "a.jpg"))
    const b = keepFile(new File(["x"], "b.jpg"))
    releaseFiles([
      { key: a, url: "blob:a" },
      { key: b, url: "" },
    ])
    assert.isUndefined(fileOf(a))
    assert.isUndefined(fileOf(b))
    assert.deepStrictEqual(revoke.mock.calls, [["blob:a"]])
  })
})

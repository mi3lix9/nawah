import { assert, describe, it } from "@effect/vitest"
import { fileProblem, MAX_FILE_BYTES } from "./wallpaper.ts"

describe("wallpaper photo", () => {
  it("takes an image up to the size cap; refuses a bigger one and a non-image", () => {
    assert.isNull(fileProblem({ type: "image/jpeg", size: 3_000_000 }))
    assert.isNull(fileProblem({ type: "image/png", size: MAX_FILE_BYTES }))
    assert.strictEqual(fileProblem({ type: "image/jpeg", size: MAX_FILE_BYTES + 1 }), "tooBig")
    assert.strictEqual(fileProblem({ type: "application/pdf", size: 10 }), "notImage")
    assert.strictEqual(fileProblem({ type: "", size: 10 }), "notImage")
  })
})

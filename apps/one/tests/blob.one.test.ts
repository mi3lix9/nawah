import { expect, test } from "one/test"
import { typedBlob } from "../src/features/conversation/attach/picked.ts"

test("an untyped blob takes the picked file's type", () => {
  expect(typedBlob(new Blob(["x"]), "image/png").type).toBe("image/png")
})

test("a typed blob keeps its own", () => {
  const b = new Blob(["x"], { type: "video/mp4" })
  expect(typedBlob(b, "image/png")).toBe(b)
})

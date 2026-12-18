import { expect, test } from "one/test"
import { kindOfType } from "@nawah/client"
import { isAlbumPick, mixesKinds, type Picked } from "../src/features/conversation/attach/picked.ts"

const pick = (name: string, type: string): Picked => ({
  key: name,
  uri: `file:///${name}`,
  name,
  type,
  size: 1,
  kind: kindOfType(type),
})

test("Gallery takes photos the server stores as images, and video", () => {
  expect(
    ["a.jpg:image/jpeg", "b.mp4:video/mp4"].map((s) => isAlbumPick(pick(...(s.split(":") as [string, string])))),
  ).toEqual([true, true])
  expect(isAlbumPick(pick("c.svg", "image/svg+xml"))).toBe(false)
  expect(isAlbumPick(pick("d.heic", "image/heic"))).toBe(false)
  expect(isAlbumPick(pick("e.pdf", "application/pdf"))).toBe(false)
})

test("a photo with a file is a mix; photos with a video, or one kind alone, are not", () => {
  expect(mixesKinds([pick("a.jpg", "image/jpeg"), pick("b.svg", "image/svg+xml")])).toBe(true)
  expect(mixesKinds([pick("a.jpg", "image/jpeg"), pick("b.mp4", "video/mp4")])).toBe(false)
  expect(mixesKinds([pick("a.pdf", "application/pdf"), pick("b.svg", "image/svg+xml")])).toBe(false)
  expect(mixesKinds([])).toBe(false)
})

import { $ } from "bun"
import { expect, test } from "bun:test"
import { ARCHIVE, sourceHash } from "../../native/android/push/build.ts"

test("the Android notification library in Git is made from the source beside it", async () => {
  const made = await $`unzip -p ${ARCHIVE} source.sha256`.text()
  // Not equal: run `bun apps/one/native/android/push/build.ts`.
  expect(made).toBe(await sourceHash())
})

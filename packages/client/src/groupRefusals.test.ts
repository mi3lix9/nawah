import { readFileSync } from "node:fs"
import { assert, describe, it } from "@effect/vitest"
import { Forbidden, NotFound } from "@nawah/contracts"
import { setLocale } from "@nawah/ui/i18n"
import { knowsAuthWords } from "./authWords.ts"
import { groupRefusal } from "./groupRefusals.ts"
import { describeFailure } from "./NawahClient.ts"

const inArabic = <A>(f: () => A): A => {
  setLocale("ar")
  try {
    return f()
  } finally {
    setLocale("en")
  }
}
const ARABIC = /[\u0600-\u06FF]/

const FILES = [
  "groups/BanService.ts",
  "groups/GroupDeletion.ts",
  "groups/GroupNotices.ts",
  "groups/GroupService.ts",
  "groups/OverwriteService.ts",
  "groups/PhotoStore.ts",
  "groups/RoleService.ts",
  "groups/membership.ts",
  "permissions/GroupPermissions.ts",
  "connections/ConnectionService.ts",
]
/** In those files, but nobody reads them as a refusal. */
const NOT_SAID = ["PhotoStore.put without a bucket", "Who can add me to Groups"]

/** Every sentence the server's Group code can refuse with, from its own source; a number or name in it is `7`. */
const serverSentences = () => {
  const text = FILES.map((f) =>
    readFileSync(new URL(`../../../apps/server/src/${f}`, import.meta.url), "utf8").replace(
      /^\s*(\/\/|\/?\*).*$/gm,
      "",
    ),
  ).join("\n")
  const found = [...text.matchAll(/"([A-Z@][^"\n]* [^"\n]*)"|`([A-Z@][^`\n]* [^`\n]*)`/g)].map((m) => m[1] ?? m[2]!)
  return [...new Set(found)]
    .filter((s) => !/^(SELECT|INSERT|UPDATE|DELETE|AND)\b/.test(s) && !NOT_SAID.includes(s))
    .map((s) => s.replace("${flag}", "ManageRooms").replace(/\$\{[^}]+\}/g, "7"))
}

describe("a Group's refusals", () => {
  it("every sentence the server can refuse with is said in Arabic", () => {
    const sentences = serverSentences().filter((s) => !knowsAuthWords(s))
    assert.isAbove(sentences.length, 40)
    inArabic(() =>
      assert.deepStrictEqual(
        sentences.filter((s) => !ARABIC.test(groupRefusal(s) ?? "")),
        [],
      ),
    )
  })
  it("a permission is named in plain words, in both languages", () => {
    const e = new Forbidden({ message: "You need the ManageRooms permission to do this" })
    assert.strictEqual(describeFailure(e), "You need this permission: Add, move and delete Rooms")
    assert.match(
      inArabic(() => describeFailure(e)),
      /إضافة الغرف/,
    )
  })
  it("a Room's name stays as it was typed", () => {
    assert.include(
      inArabic(() => groupRefusal("#design already exists"))!,
      "design",
    )
    assert.strictEqual(groupRefusal("#design already exists"), "#design already exists")
  })
  it("what wasn't found is named too, and words of a newer server stay", () => {
    assert.strictEqual(
      inArabic(() => describeFailure(new NotFound({ what: "room", id: "x" }))),
      "غير موجود: الغرفة",
    )
    assert.strictEqual(
      inArabic(() => describeFailure(new Forbidden({ message: "Something new" }))),
      "Something new",
    )
  })
})

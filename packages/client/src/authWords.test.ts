import { readFileSync } from "node:fs"
import { assert, describe, it } from "@effect/vitest"
import { setLocale } from "@nawah/ui/i18n"
import { authFailed, authWords, inviteProblem, knowsAuthWords } from "./authWords.ts"
import { clientEn } from "./messages.ts"

const inArabic = <A>(f: () => A): A => {
  setLocale("ar")
  try {
    return f()
  } finally {
    setLocale("en")
  }
}
const ARABIC = /[\u0600-\u06FF]/

/** Every sentence the server's sign-in and sign-up can answer with, from its own source. */
const serverSentences = () => {
  const read = (file: string) => readFileSync(new URL(`../../../apps/server/src/${file}`, import.meta.url), "utf8")
  const texts = [
    "auth/routes.ts",
    "auth/Admission.ts",
    "auth/EmailCodes.ts",
    "accounts/routes.ts",
    "accounts/AccountDeletion.ts",
  ]
    .map(read)
    .join("\n")
  const quoted = [...texts.matchAll(/"([A-Z][^"\n]* [^"\n]*)"/g)].map((m) => m[1]!)
  return [...new Set(quoted)].filter((s) => !/^(SELECT|INSERT|UPDATE|DELETE)\b/.test(s))
}

describe("the server's refusals", () => {
  it("every sentence it can answer with has words here", () => {
    const sentences = serverSentences()
    assert.isAbove(sentences.length, 15)
    assert.deepStrictEqual(
      sentences.filter((s) => !knowsAuthWords(s)),
      [],
    )
  })
  it("are said in Arabic", () => {
    inArabic(() => {
      for (const s of serverSentences()) assert.match(authWords(s), ARABIC, s)
      const domains = authWords("Use an email at acme.com or acme.sa, or an invite link.", "email")
      assert.include(domains, "@acme.com")
      assert.include(domains, "@acme.sa")
      assert.notInclude(domains, "Use an email")
    })
  })
  it("a sentence from a newer server stays in English and is a plain one about its field in Arabic", () => {
    assert.strictEqual(authWords("Emails from the moon are out.", "email"), "Emails from the moon are out.")
    inArabic(() => {
      assert.match(authWords("Emails from the moon are out.", "email"), ARABIC)
      assert.match(authWords("Something new"), ARABIC)
    })
  })
  it("carry what the screens act on, whatever the language", () => {
    const code = (message: string | null, status = 409) => authFailed({ message, status }).code
    assert.strictEqual(code("That email already has an account. Sign in instead."), "email-taken")
    assert.strictEqual(code("That handle is taken. Try another."), "handle-taken")
    assert.strictEqual(code("You're not in this workspace. Ask an admin for an invite link."), "needs-invite")
    assert.strictEqual(code("Wrong email or password", 401), "wrong-password")
    assert.strictEqual(code(null, 401), "wrong-password")
    assert.strictEqual(code("Choose a new owner for your Groups and Channels first"), "needs-owner")
    assert.isUndefined(code(null, 502))
    assert.strictEqual(authFailed({ message: null, status: 502 }).message, clientEn["auth.err.server"])
    inArabic(() => assert.strictEqual(code("Wrong email or password", 401), "wrong-password"))
  })
})

describe("why an invite doesn't work", () => {
  it("tells ended, used up, unknown and banned apart, and keeps a lost connection out of it", () => {
    assert.strictEqual(inviteProblem({ _tag: "Invalid", message: "This invite has expired" }), "ended")
    assert.strictEqual(inviteProblem({ _tag: "Invalid", message: "This invite has been used up" }), "used-up")
    assert.strictEqual(inviteProblem({ _tag: "Invalid", message: "This invite was stopped" }), "stopped")
    assert.strictEqual(inviteProblem({ _tag: "NotFound", message: "Not found: invite" }), "unknown")
    assert.strictEqual(inviteProblem({ _tag: "Forbidden", message: "You're banned from this Group" }), "banned")
    assert.strictEqual(inviteProblem({ _tag: "Offline", message: "Lost the connection." }), "other")
  })
})

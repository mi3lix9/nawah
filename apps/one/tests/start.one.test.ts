import { inviteOf } from "@nawah/client"
import { expect, test } from "one/test"
import { elsewhere, joinGroup, readServer } from "../src/features/join/links.ts"
import { type FirstFacts, firstStep } from "../src/features/onboarding/firstStep.ts"

const fresh: FirstFacts = { fresh: true, said: false, sent: false, typing: false, alone: false, canAsk: true }

test("a new person's chat offers one thing at a time: hi, then notifications once", () => {
  expect(firstStep(fresh)).toBe("hi")
  expect(firstStep({ ...fresh, said: true })).toBe("notify")
  expect(firstStep({ ...fresh, said: true, canAsk: false })).toBe(null)
  expect(firstStep({ ...fresh, alone: true })).toBe("invite")
})

test("nothing stands over the message bar while they type, or for someone who isn't new", () => {
  expect(firstStep({ ...fresh, typing: true })).toBe(null)
  expect(firstStep({ ...fresh, said: true, fresh: false })).toBe(null)
  // On a phone, somebody with an old account is asked after sending something from it, and only that.
  const old = { ...fresh, fresh: false, said: true, sent: true, alone: true }
  expect(firstStep(old)).toBe("notify")
  expect(firstStep({ ...old, canAsk: false })).toBe(null)
  expect(firstStep({ ...old, typing: true })).toBe(null)
})

test("an invite link typed as a server brings both", () => {
  expect(readServer(" https://chat.example/join/7s3x9h7qwk ").address).toBe("https://chat.example")
  expect(readServer("https://chat.example/join/7s3x9h7qwk").invite?.code).toBe("7s3x9h7qwk")
  expect(readServer("chat.example").address).toBe("chat.example")
  expect(readServer("chat.example").invite).toBe(null)
})

test("a link for another server says whose it is", () => {
  const server = { kind: "real", url: "https://api.chat.example", name: null } as const
  const other = inviteOf("https://other.example/join/7s3x9h7qwk")!
  expect(elsewhere(other, server)).toBe("other.example")
  expect(elsewhere(inviteOf("https://api.chat.example/join/7s3x9h7qwk")!, server)).toBe(null)
  expect(elsewhere(inviteOf("7s3x9h7qwk")!, server)).toBe(null)
  expect(elsewhere(other, { kind: "demo" })).toBe(null)
})

const failure = (_tag: string) => Object.assign(new Error(_tag), { _tag })
const session = (join: () => Promise<unknown>) =>
  ({ call: (tag: string) => (tag === "groups.join" ? join() : Promise.resolve({ group: { id: "g_1" } })) }) as never

test("joining a Group I am in already opens it; any other refusal stays one", async () => {
  expect(
    await joinGroup(
      session(() => Promise.resolve({ id: "g_2" })),
      "code",
    ),
  ).toBe("g_2")
  expect(
    await joinGroup(
      session(() => Promise.reject(failure("Conflict"))),
      "code",
    ),
  ).toBe("g_1")
  const refused = await joinGroup(
    session(() => Promise.reject(failure("Forbidden"))),
    "code",
  ).catch((e) => e._tag)
  expect(refused).toBe("Forbidden")
})

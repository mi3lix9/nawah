import { describe, expect, it } from "@effect/vitest"
import {
  backAction,
  AuthError,
  celebrates,
  firstBad,
  formErrors,
  fromAuthFailed,
  pick,
  stepOf,
  storyStep,
  storyTap,
} from "./logic.ts"

describe("story", () => {
  it("a tap on the start third goes back, elsewhere goes on", () => {
    expect(storyTap(10, 300, false)).toBe(-1)
    expect(storyTap(150, 300, false)).toBe(1)
    expect(storyTap(290, 300, false)).toBe(1)
  })
  it("right-to-left, the start is on the right", () => {
    expect(storyTap(290, 300, true)).toBe(-1)
    expect(storyTap(150, 300, true)).toBe(1)
    expect(storyTap(10, 300, true)).toBe(1)
  })
  it("steps stay inside the story and stop at the last slide", () => {
    expect(storyStep(0, 1, 4)).toBe(1)
    expect(storyStep(0, -1, 4)).toBe(0)
    expect(storyStep(3, 1, 4)).toBe(3)
    expect(storyStep(3, -1, 4)).toBe(2)
  })
})

describe("sign-up steps", () => {
  it("email and password are on step 1, name and handle on step 2", () => {
    expect(stepOf("email")).toBe(1)
    expect(stepOf("password")).toBe(1)
    expect(stepOf("displayName")).toBe(2)
    expect(stepOf("handle")).toBe(2)
  })
  it("the first wrong field follows the screen order", () => {
    expect(firstBad({ handle: "h", password: "p" })).toBe("password")
    expect(firstBad({ handle: "h", displayName: "n" })).toBe("displayName")
    expect(firstBad({})).toBeNull()
  })
  it("pick keeps only one step's errors", () => {
    expect(pick({ email: "e", handle: "h" }, ["email", "password"])).toEqual({ email: "e" })
    expect(pick({ handle: "h" }, ["email", "password"])).toEqual({})
  })
})

describe("auth errors", () => {
  it("a server error naming a field goes under that field", () => {
    expect(formErrors(fromAuthFailed({ message: "Taken.", field: "handle" }))).toEqual({
      fields: { handle: "Taken." },
      general: null,
    })
  })
  it("a server error without a field is one general line", () => {
    expect(formErrors(fromAuthFailed({ message: "Wrong email or password." }))).toEqual({
      fields: {},
      general: "Wrong email or password.",
    })
    expect(formErrors(new Error("Offline"))).toEqual({ fields: {}, general: "Offline" })
  })
  it("form checks keep one line per field", () => {
    const e = new AuthError({ email: "Enter your email.", password: "Too short." })
    expect(e.message).toBe("Enter your email. Too short.")
    expect(formErrors(e).fields).toEqual({ email: "Enter your email.", password: "Too short." })
  })
})

describe("celebration", () => {
  it("plays after a sign-up only", () => {
    expect(celebrates("sign-up", false)).toBe(true)
    expect(celebrates("sign-in", false)).toBe(false)
  })
  it("is skipped under reduce motion", () => {
    expect(celebrates("sign-up", true)).toBe(false)
  })
})

describe("backAction", () => {
  it("during the celebration Back goes on into the app (the account exists)", () => {
    expect(backAction(true, "sign-up", 2)).toBe("app")
    expect(backAction(false, "sign-up", 2)).toBe("step1")
    expect(backAction(false, "sign-up", 1)).toBe("welcome")
    expect(backAction(false, "sign-in", 1)).toBe("welcome")
  })
})

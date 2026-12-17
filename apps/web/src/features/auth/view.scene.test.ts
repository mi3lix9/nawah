import { AuthFailed } from "@nawah/client"
import type { Person } from "@nawah/contracts"
import { setLocale } from "@nawah/ui"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { App } from "../../app/App.ts"
import * as C from "../../app/commands.ts"
import { Message } from "../../app/messages.ts"
import { initialModel } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { PlayLottie } from "./lottie.ts"

const props = {
  sessionId: "s1",
  theme: "system",
  listWidth: 340,
  windowWidth: 1400,
  mobile: false,
  t3: false,
  route: AppRoute.Home(),
} as const

/** The slide's animation as the view asks for it. */
const slideAnimation = (name: string, o: { playing?: boolean; still?: boolean } = {}) =>
  PlayLottie({ src: `/onboarding/${name}.lottie`, loop: true, playing: o.playing ?? true, still: o.still ?? false })

const sceneWith = (auth: Partial<ReturnType<typeof initialModel>["auth"]> = {}) =>
  HtmlScene.make(App, props).pipe(
    Effect.map((s) => {
      const model = initialModel(props)
      s.given({ ...model, boot: "signed-out", auth: { ...model.auth, ...auth } })
      return s.expectMount(slideAnimation("s1-chats", { still: auth.still ?? false }))
    }),
  )
const scene = sceneWith()

const person = {
  id: "p_ali",
  handle: "ali",
  displayName: "Ali",
  avatarColor: "#0f766e",
  photoUpdatedAt: null,
  createdAt: 0,
} as unknown as Person
/** The signed-in app's chat list. */
const app = Locator.attr("data-pane", "list")
const once = (name: string) =>
  PlayLottie({ src: `/onboarding/${name}.lottie`, loop: false, playing: true, still: false })

const title = (name: string) => HtmlLocator.role("heading", { name })
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const box = (name: string | RegExp) => HtmlLocator.role("textbox", { name })
const focused = (s: HtmlScene.Steps<typeof App>) =>
  s.expectExact(HtmlCommand.Focus).resolve(HtmlCommand.Focus, { found: true })

/** Clicks Get started and fills step 1 with good values. */
const toStep2 = (s: HtmlScene.Steps<typeof App>) =>
  s
    .click(button("Get started"))
    .type(box("Email"), "ali@example.com")
    .type(HtmlLocator.label("Password"), "correct horse")
    .click(button("Next"))

describe("Welcome story", () => {
  it.effect("click halves, arrow keys and frames move between slides; Skip jumps to the last", () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.expect(title("Chats and Groups")).toExist()
      s.click(button("Next")).expect(title("Threads and mentions")).toExist()
      s.click(button("Back")).expect(title("Chats and Groups")).toExist()
      s.fireDocument("keydown", { key: "ArrowRight" }).expect(title("Threads and mentions")).toExist()
      s.fireDocument("keydown", { key: "ArrowLeft" }).expect(title("Chats and Groups")).toExist()
      // Plays on its own: 5 s of frames (each frame counts at most 100 ms).
      for (let i = 0; i < 60; i++) s.frame(100)
      s.expect(title("Threads and mentions")).toExist()
      // Space pauses: no frames are asked for until Space again.
      s.fireDocument("keydown", { key: " " })
      assert.throws(() => s.frame(100), /nothing listens/)
      s.fireDocument("keydown", { key: " " }).frame(100)
      s.click(button("Skip")).expect(title("You stay in control")).toExist()
      s.expect(button("Skip")).toBeAbsent()
      // The last slide doesn't loop.
      s.click(button("Next")).expect(title("You stay in control")).toExist()
    }),
  )

  it.effect("a long press pauses and its release stays on the slide; a quick tap still moves", () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.fire(button("Next"), "pointerdown", {})
      for (let i = 0; i < 60; i++) s.frame(100)
      s.fire(button("Next"), "pointerup", {}).fire(button("Next"), "click", {})
      s.expect(title("Chats and Groups")).toExist()
      s.click(button("Next")).expect(title("Threads and mentions")).toExist()
      // A hold released off the slide sends no click: the next keyboard activation still moves.
      s.fire(button("Next"), "pointerdown", {})
      for (let i = 0; i < 5; i++) s.frame(100)
      s.fire(button("Next"), "pointerleave", {}).click(button("Next"))
      s.expect(title("Bots on your own computer")).toExist()
    }),
  )

  it.effect("in Arabic the arrows are mirrored", () =>
    Effect.gen(function* () {
      setLocale("ar")
      const s = yield* scene
      s.fireDocument("keydown", { key: "ArrowLeft" }).expect(title("سلاسل وإشارات")).toExist()
    }).pipe(Effect.ensuring(Effect.sync(() => setLocale("en")))),
  )

  it.effect("I have an account opens sign in; Back returns to the story", () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.click(button("I have an account")).expect(title("Welcome back")).toExist()
      s.click(button("Show password"))
      s.expect(button("Hide password")).toHaveAttribute("aria-pressed", "true")
      s.click(button("Back")).expectMount(slideAnimation("s1-chats")).expect(title("Chats and Groups")).toExist()
    }),
  )
})

describe("Welcome story animations", () => {
  it.effect("each slide plays its own animation, paused while the story is paused", () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.expect(Locator.attr("data-lottie", "s1-chats")).toExist()
      s.click(button("Next")).expectMount(slideAnimation("s2-threads"))
      s.expect(Locator.attr("data-lottie", "s2-threads")).toExist()
      s.expect(Locator.attr("data-lottie")).toHaveCount(1)
      s.fireDocument("keydown", { key: " " }).expectMount(slideAnimation("s2-threads", { playing: false }))
      s.fireDocument("keydown", { key: " " }).expectMount(slideAnimation("s2-threads"))
      s.fire(button("Next"), "pointerdown", {}).expectMount(slideAnimation("s2-threads", { playing: false }))
    }),
  )

  it.effect("with reduced motion the animation shows a still frame", () =>
    Effect.gen(function* () {
      const s = yield* sceneWith({ still: true })
      s.click(button("Next")).expectMount(slideAnimation("s2-threads", { still: true }))
    }),
  )
})

describe("Celebration after sign-up", () => {
  const signUp = (s: HtmlScene.Steps<typeof App>) => {
    toStep2(s).type(box("Display name"), "Ali").click(button("Create account"))
    return s.expectExact(C.SignUp).resolve(C.SignUp, Message.SignedIn({ person }))
  }

  it.effect("plays after Create account, then the app shows on its own or on a click", () =>
    Effect.gen(function* () {
      const s = signUp(yield* scene)
      s.expect(title("Welcome, Ali!")).toExist()
      s.expectMount(once("celebrate-confetti")).expectMount(once("celebrate-success"))
      assert.include(s.subscriptions, "celebration")
      s.click(title("Welcome, Ali!")).expect(title("Welcome, Ali!")).toBeAbsent()
      assert.notInclude(s.subscriptions, "celebration")
      s.expect(app).toExist()
    }),
  )

  it.effect("Escape skips it", () =>
    Effect.gen(function* () {
      const s = signUp(yield* scene)
      s.expectMount(once("celebrate-confetti")).expectMount(once("celebrate-success"))
      s.fireDocument("keydown", { key: "Escape" }).expect(title("Welcome, Ali!")).toBeAbsent()
    }),
  )

  it.effect("not after sign in", () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.click(button("I have an account"))
        .type(box("Email"), "ali@example.com")
        .type(HtmlLocator.label("Password"), "correct horse")
        .click(button("Sign in"))
      s.expectExact(C.SignIn).resolve(C.SignIn, Message.SignedIn({ person }))
      s.expect(title("Welcome, Ali!")).toBeAbsent()
      s.expect(app).toExist()
    }),
  )

  it.effect("not with reduced motion", () =>
    Effect.gen(function* () {
      const s = signUp(yield* sceneWith({ still: true }))
      s.expect(title("Welcome, Ali!")).toBeAbsent()
      s.expect(app).toExist()
    }),
  )
})

describe("Sign up in two steps", () => {
  it.effect("Next is blocked by an inline password error that clears as you type", () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.click(button("Get started")).expect(title("Create your account")).toExist()
      s.expect(Locator.text("Step 1 of 2")).toExist()
      s.type(box("Email"), "ali@example.com").type(HtmlLocator.label("Password"), "short").click(button("Next"))
      focused(s)
      s.expect(title("Create your account")).toExist()
      s.expect(HtmlLocator.label("Password")).toHaveAttribute("aria-invalid", "true")
      s.expect(HtmlLocator.label("Password")).toHaveAttribute("aria-describedby", "auth-password-error")
      s.expect(Locator.text("Password needs at least 8 characters (3 more).")).toExist()
      s.expect(box("Email")).toHaveAttribute("aria-invalid", "false")
      s.type(HtmlLocator.label("Password"), "shorter")
      s.expect(HtmlLocator.label("Password")).toHaveAttribute("aria-invalid", "false")
    }),
  )

  it.effect("a bad email shows on blur", () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.click(button("Get started")).type(box("Email"), "ali@").blur(box("Email"))
      s.expect(box("Email")).toHaveAttribute("aria-invalid", "true")
    }),
  )

  it.effect("Back from step 2 keeps what was typed; the handle hint follows the handle", () =>
    Effect.gen(function* () {
      const s = yield* scene
      toStep2(s).expect(title("How should people see you?")).toExist()
      s.expect(Locator.text("Step 2 of 2")).toExist()
      s.expect(Locator.text("pick one from your name")).toExist()
      s.type(box("Handle (optional)"), "Ali_K")
      s.expect(box("Handle (optional)")).toHaveValue("Ali_K")
      s.expect(Locator.text("@ali_k")).toExist()
      s.click(button("Back")).expect(box("Email")).toHaveValue("ali@example.com")
      s.click(button("Next")).expect(box("Handle (optional)")).toHaveValue("Ali_K")
    }),
  )

  it.effect("a blank handle is fine; a taken handle comes back under the handle on step 2", () =>
    Effect.gen(function* () {
      const s = yield* scene
      toStep2(s).type(box("Display name"), "Ali").click(button("Create account"))
      s.expectExact(
        C.SignUp.make({ email: "ali@example.com", password: "correct horse", handle: "", displayName: "Ali" }),
      )
      s.resolve(C.SignUp, Message.FailedAuth({ reason: "That handle is taken.", field: "handle" }))
      focused(s)
      s.expect(title("How should people see you?")).toExist()
      s.expect(box("Handle (optional)")).toHaveAttribute("aria-invalid", "true")
      s.expect(Locator.text("That handle is taken.")).toExist()
      s.expect(HtmlLocator.role("alert")).toBeAbsent()
    }),
  )

  it.effect("a taken email moves back to step 1; a failure without a field shows in the alert", () =>
    Effect.gen(function* () {
      const s = yield* scene
      toStep2(s).type(box("Display name"), "Ali").click(button("Create account"))
      s.expectExact(C.SignUp).resolve(
        C.SignUp,
        Message.FailedAuth({ reason: new AuthFailed({ message: "Email taken." }).message, field: "email" }),
      )
      focused(s)
      s.expect(box("Email")).toHaveAttribute("aria-invalid", "true")
      s.click(button("Next")).click(button("Create account"))
      s.expectExact(C.SignUp).resolve(C.SignUp, Message.FailedAuth({ reason: "The server is unreachable." }))
      s.expect(HtmlLocator.role("alert")).toHaveText("The server is unreachable.")
    }),
  )
})

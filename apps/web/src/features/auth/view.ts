// Signed out: a story-style welcome (4 slides), sign in, and sign up in two steps.
import { normalizeHandle } from "@nawah/contracts"
import { Button, Icon } from "@nawah/ui"
import { Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { type AuthField, type AuthForm, type Model, STORY_MS, STORY_SLIDES } from "../../app/model.ts"
import { t } from "../../i18n.ts"
import { PlayLottie } from "./lottie.ts"

type H = Html.H<Message>

export const AuthFieldRef = Html.ref("Auth.field", "input")

const input =
  "h-11 w-full rounded-md border bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)] aria-[invalid=true]:border-[var(--danger)]"

const LOTTIES = ["s1-chats", "s2-threads", "s3-bot", "s4-approve"]

/** The slide's animation on a light tile, so its baked-in colours read in dark mode too. One player, for the slide on
 * screen. */
const SlideAnimation = (h: H, a: AuthForm) =>
  h.div.class("rounded-[28px] bg-[#f4f4f5] p-3 transition-opacity", a.paused && "opacity-85").children(
    h.canvas
      .attrs({ "aria-hidden": "true", "data-lottie": LOTTIES[a.slide]! })
      .class("block size-[min(250px,34dvh)]")
      .onMount(
        PlayLottie({
          src: `/onboarding/${LOTTIES[a.slide]}.lottie`,
          loop: true,
          playing: !a.paused,
          still: a.still,
        }).pipe(Mount.map(() => Message.Ignored())),
      ),
  )

const slideText = [
  ["onboard.s1.title", "onboard.s1.body"],
  ["onboard.s2.title", "onboard.s2.body"],
  ["onboard.s3.title", "onboard.s3.body"],
  ["onboard.s4.title", "onboard.s4.body"],
] as const

/** The story-card frame: full screen on a phone, a centred 9:16-ish card on desktop. */
const frame =
  "flex w-full flex-col bg-[var(--bg)] md:max-w-[420px] md:rounded-2xl md:border md:border-[var(--rule)] md:shadow-[var(--shadow)]"

const Welcome = (h: H, a: AuthForm) => {
  const last = a.slide === STORY_SLIDES - 1
  const fill = (i: number) => (i < a.slide ? 1 : i > a.slide ? 0 : a.still ? 1 : Math.min(1, a.elapsed / STORY_MS))
  const [title, body] = slideText[a.slide]!
  const release = () => Message.HeldStory({ held: false })
  return h.section
    .attrs({ "aria-roledescription": "carousel", "aria-label": t("auth.sub") })
    .class(frame, "relative h-full overflow-hidden md:h-[min(780px,calc(100dvh-32px))]")
    .children(
      h.div
        .class("flex gap-1 px-3 pt-3")
        .attr("aria-hidden", "true")
        .children(
          ...Array.from({ length: STORY_SLIDES }, (_, i) =>
            h.span
              .class("h-[3px] flex-1 overflow-hidden rounded-full bg-[var(--rule)]")
              .children(h.span.class("block h-full bg-[var(--accent)]").style({ width: `${fill(i) * 100}%` })),
          ),
        ),
      h.div
        .class("flex h-12 items-center justify-between px-3")
        .children(
          h.img.attrs({ src: "/favicon.svg", alt: "Nawah", width: "28", height: "28" }).class("h-7 w-7"),
          last
            ? null
            : Button(h, "ghost").class("h-8 px-3").on("click", Message.SkippedStory()).children(t("onboard.skip")),
        ),
      h.div
        .class("relative flex flex-1 flex-col select-none")
        .on("pointerdown", () => Message.HeldStory({ held: true }))
        .on("pointerup", release)
        .on("pointerleave", () => Message.HeldStory({ held: false, left: true }))
        .on("pointercancel", () => Message.HeldStory({ held: false, left: true }))
        .children(
          h.div
            .class("flex flex-1 items-center justify-center px-6")
            .attrs({
              role: "group",
              "aria-roledescription": "slide",
              "aria-label": t("onboard.step", { n: a.slide + 1, total: STORY_SLIDES }),
            })
            .children(SlideAnimation(h, a)),
          h.div
            .class("px-6 pb-4 text-center")
            .children(
              h.h1.class("text-2xl font-bold").children(t(title)),
              h.p.class("mt-2 text-[15px] text-[var(--muted)]").children(t(body)),
            ),
          // Tap zones over the slide: the start half goes back, the end half forward (mirrored in Arabic).
          h.button
            .attrs({ type: "button", "aria-label": t("onboard.back") })
            .class("absolute inset-y-0 start-0 w-1/2 cursor-default outline-none")
            .on("click", Message.MovedStory({ by: -1, tap: true })),
          h.button
            .attrs({ type: "button", "aria-label": t("onboard.next") })
            .class("absolute inset-y-0 end-0 w-1/2 cursor-default outline-none")
            .on("click", Message.MovedStory({ by: 1, tap: true })),
        ),
      h.div.class("flex flex-col gap-2 px-6 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]").children(
        Button(h, "primary")
          .class("h-11")
          .on("click", Message.OpenedAuth({ stage: "sign-up" }))
          .children(t("onboard.getStarted")),
        Button(h, "secondary")
          .class("h-11")
          .on("click", Message.OpenedAuth({ stage: "sign-in" }))
          .children(t("onboard.haveAccount")),
      ),
    )
}

const eye = (h: H, open: boolean) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      width: "18",
      height: "18",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    })
    .children(
      h.path.attr("d", "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"),
      h.circle.attrs({ cx: "12", cy: "12", r: "3" }),
      open ? null : h.path.attr("d", "M3 3l18 18"),
    )

const Field = (
  h: H,
  a: AuthForm,
  o: {
    readonly label: string
    readonly name: AuthField
    readonly autocomplete: string
    readonly hint?: string
  },
) => {
  const error = a.errors[o.name]
  const password = o.name === "password"
  const plain = o.name === "email" || o.name === "handle"
  const errorId = `auth-${o.name}-error`
  const hintId = `auth-${o.name}-hint`
  return h.div.class("flex flex-col gap-1").children(
    h.label.class("text-sm font-medium").attr("for", `auth-${o.name}`).children(o.label),
    h.div.class("relative").children(
      h.input
        .ref(AuthFieldRef.at(o.name))
        .attrs({
          id: `auth-${o.name}`,
          name: o.name,
          type: password ? (a.showPassword ? "text" : "password") : o.name === "email" ? "email" : "text",
          autocomplete: o.autocomplete,
          "aria-invalid": error ? "true" : "false",
          "aria-describedby": [error ? errorId : null, o.hint ? hintId : null].filter(Boolean).join(" ") || undefined,
          ...(plain ? { autocapitalize: "none", spellcheck: "false" } : {}),
        })
        .class(input, error ? "border-[var(--danger)]" : "border-[var(--rule-strong)]", password && "pe-11")
        .value(a[o.name])
        .on("input", ({ value }) => Message.ChangedAuthField({ field: o.name, value }))
        .on("blur", Message.BlurredAuthField({ field: o.name })),
      password
        ? h.button
            .attrs({
              type: "button",
              "aria-label": a.showPassword ? t("onboard.hidePassword") : t("onboard.showPassword"),
              "aria-pressed": a.showPassword ? "true" : "false",
            })
            .class(
              "absolute inset-y-0 end-0 flex w-11 items-center justify-center text-[var(--muted)] hover:text-[var(--ink)]",
            )
            .on("click", Message.ToggledShowPassword())
            .children(eye(h, !a.showPassword))
        : null,
    ),
    error ? h.p.attr("id", errorId).class("text-sm text-[var(--danger)]").children(error) : null,
    o.hint ? h.p.attr("id", hintId).class("text-xs text-[var(--muted)]").children(o.hint) : null,
  )
}

const BackButton = (h: H) =>
  Button(h, "ghost")
    .class("h-9 px-2")
    .on("click", Message.ClickedAuthBack())
    .children(Icon(h, "back", 18), t("onboard.back"))

const Alert = (h: H, a: AuthForm) =>
  a.error
    ? h.p
        .attr("role", "alert")
        .class("rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]")
        .children(a.error)
    : null

const Switch = (h: H, lead: string, to: "sign-in" | "sign-up", label: string) =>
  h.p.class("text-center text-sm text-[var(--muted)]").children(
    lead,
    h.button
      .attr("type", "button")
      .class("font-semibold text-[var(--accent)]")
      .on("click", Message.OpenedAuth({ stage: to }))
      .children(label),
  )

const card = (h: H, label: string) =>
  h.form
    .attrs({ "aria-label": label, novalidate: "" })
    .class(frame, "min-h-full gap-5 p-6 md:min-h-0")
    .on("submit", Message.SubmittedAuth(), { preventDefault: true })

const SignIn = (h: H, a: AuthForm) =>
  card(h, t("auth.signIn")).children(
    h.div.class("-ms-2").children(BackButton(h)),
    h.div.children(
      h.h1.class("text-2xl font-bold").children(t("onboard.welcomeBack")),
      h.p.class("mt-1 text-sm text-[var(--muted)]").children(t("auth.sub")),
    ),
    Field(h, a, { label: t("auth.email"), name: "email", autocomplete: "email" }),
    Field(h, a, { label: t("auth.password"), name: "password", autocomplete: "current-password" }),
    Alert(h, a),
    Button(h, "primary")
      .attr("type", "submit")
      .class("h-11")
      .disabled(a.busy)
      .children(a.busy ? t("auth.oneMoment") : t("auth.signIn")),
    Switch(h, t("auth.newHere"), "sign-up", t("auth.signUp")),
  )

const SignUp = (h: H, a: AuthForm) => {
  const handle = normalizeHandle(a.handle)
  return card(h, t("auth.signUp")).children(
    h.div.class("flex items-center justify-between gap-3").children(
      h.div.class("-ms-2").children(BackButton(h)),
      h.div.class("flex items-center gap-2 text-xs text-[var(--muted)]").children(
        t("onboard.step", { n: a.step, total: 2 }),
        h.span
          .class("flex gap-1")
          .attr("aria-hidden", "true")
          .children(
            ...[1, 2].map((n) =>
              h.span.class("h-1.5 w-6 rounded-full", n <= a.step ? "bg-[var(--accent)]" : "bg-[var(--rule)]"),
            ),
          ),
      ),
    ),
    h.div.children(
      h.h1.class("text-2xl font-bold").children(a.step === 1 ? t("onboard.accountTitle") : t("onboard.profileTitle")),
      h.p
        .class("mt-1 text-sm text-[var(--muted)]")
        .children(a.step === 1 ? t("onboard.accountSub") : t("onboard.profileSub")),
    ),
    ...(a.step === 1
      ? [
          Field(h, a, { label: t("auth.email"), name: "email", autocomplete: "email" }),
          Field(h, a, { label: t("auth.password"), name: "password", autocomplete: "new-password" }),
        ]
      : [
          Field(h, a, { label: t("auth.displayName"), name: "displayName", autocomplete: "name" }),
          Field(h, a, {
            label: t("onboard.handleOptional"),
            name: "handle",
            autocomplete: "username",
            hint: handle ? t("onboard.handleHint", { handle }) : t("onboard.handleAuto"),
          }),
        ]),
    Alert(h, a),
    Button(h, "primary")
      .attr("type", "submit")
      .class("h-11")
      .disabled(a.busy)
      .children(a.busy ? t("auth.oneMoment") : a.step === 1 ? t("onboard.next") : t("onboard.createAccount")),
    Switch(h, t("auth.haveAccount"), "sign-in", t("auth.signIn")),
  )
}

export const AuthView = (h: H, model: Model) => {
  const a = model.auth
  return h.main
    .class("flex h-full items-stretch justify-center overflow-y-auto bg-[var(--surface)] md:items-center md:p-4")
    .children(a.stage === "welcome" ? Welcome(h, a) : a.stage === "sign-in" ? SignIn(h, a) : SignUp(h, a))
}

const once = (h: H, name: string, className: string) =>
  h.canvas
    .attrs({ "aria-hidden": "true", "data-lottie": name })
    .class(className)
    .onMount(
      PlayLottie({ src: `/onboarding/${name}.lottie`, loop: false, playing: true, still: false }).pipe(
        Mount.map(() => Message.Ignored()),
      ),
    )

/** Right after Create account: confetti and a check over "Welcome, {name}!", then the app (on its own, or on a click). */
export const Celebration = (h: H, name: string) =>
  h.main
    .attrs({ role: "status", "aria-live": "polite" })
    .class("relative flex h-full flex-col items-center justify-center overflow-hidden bg-[var(--bg)] px-6")
    .on("click", Message.EndedCelebration())
    .children(
      once(h, "celebrate-confetti", "pointer-events-none absolute inset-0 size-full"),
      once(h, "celebrate-success", "relative size-[220px]"),
      h.h1.class("enter-rise relative text-center text-2xl font-bold").children(t("onboard.welcome", { name })),
    )

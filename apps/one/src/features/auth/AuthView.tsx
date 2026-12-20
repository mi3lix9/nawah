// Port of apps/web/src/features/auth/view.ts (+ its update in apps/web/src/app/App.ts): signed out, a story-style
// welcome (4 slides), sign in, and sign up in two steps. Shown instead of every route while signed out.
import { type AuthFailed, signInErrors, signUpErrors, signUpRequest } from "@nawah/client"
import { normalizeHandle } from "@nawah/contracts"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import { Button, cn, Icon } from "../../ui/index.ts"
import { Lottie } from "./Lottie.tsx"
import { ServerLine, ServerSheet } from "./ServerSheet.tsx"
import { StatusRulesAgent } from "../statusRules/StatusRulesAgent.tsx"
import { useEscape, useReducedMotion, useStoryKeys } from "./story.ts"

type Field = "email" | "password" | "handle" | "displayName"
type Errors = Partial<Record<Field, string>>

interface Form {
  readonly stage: "welcome" | "sign-in" | "sign-up"
  /** Sign-up step: 1 account (email, password), 2 profile (name, handle). */
  readonly step: 1 | 2
  /** Welcome story: the slide on screen and how long it has played (ms). */
  readonly slide: number
  readonly elapsed: number
  /** Held down or paused with Space. */
  readonly paused: boolean
  /** How long the current press has been held (ms), null without one: a long hold only pauses. */
  readonly heldMs: number | null
  readonly email: string
  readonly password: string
  readonly handle: string
  readonly displayName: string
  readonly showPassword: boolean
  readonly errors: Errors
  /** A failure that names no field. */
  readonly error: string | null
  readonly busy: boolean
}

const STORY_SLIDES = 4
const STORY_MS = 5000
/** A press held this long only pauses the story; shorter is a tap. */
const STORY_HOLD_MS = 250
/** How long the celebration after sign-up plays before the app shows. */
const CELEBRATION_MS = 2400

/** Sign-up step 1 holds these; step 2 the rest. In screen order, so the first error is the first on screen. */
const STEP_1: ReadonlyArray<Field> = ["email", "password"]
const FIELD_ORDER: ReadonlyArray<Field> = ["email", "password", "displayName", "handle"]
const pick = (errors: Errors, fields: ReadonlyArray<Field>): Errors =>
  Object.fromEntries(fields.flatMap((f) => (errors[f] ? [[f, errors[f]]] : [])))
const without = (errors: Errors, field: Field): Errors => {
  const { [field]: _, ...rest } = errors
  return rest
}
const formErrors = (a: Form): Errors => (a.stage === "sign-in" ? signInErrors(a) : signUpErrors(a))

const empty: Form = {
  stage: "welcome",
  step: 1,
  slide: 0,
  elapsed: 0,
  paused: false,
  heldMs: null,
  email: "",
  password: "",
  handle: "",
  displayName: "",
  showPassword: false,
  errors: {},
  error: null,
  busy: false,
}

const LOTTIES = ["s1-chats", "s2-threads", "s3-bot", "s4-approve"]
const slideText = [
  ["onboard.s1.title", "onboard.s1.body"],
  ["onboard.s2.title", "onboard.s2.body"],
  ["onboard.s3.title", "onboard.s3.body"],
  ["onboard.s4.title", "onboard.s4.body"],
] as const

const input =
  "h-11 w-full rounded-md border bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)] aria-[invalid=true]:border-[var(--danger)]"

/** The story-card frame: full screen on a phone, a centred 9:16-ish card on desktop. */
const frame =
  "flex w-full flex-col bg-[var(--bg)] md:max-w-[420px] md:rounded-2xl md:border md:border-[var(--rule)] md:shadow-[var(--shadow)]"

/** Someone who signed out (or whose session ended) has an account: the sign-in card, not the welcome story. */
let hadSession = false

/** Signed in: marks that for the next sign-out, and plays the celebration after a sign-up before the app. */
export const SignedIn = ({ children }: { children: ReactNode }) => {
  hadSession = true
  const celebrate = useUi((u) => u.celebrate)
  return (
    <>
      <StatusRulesAgent />
      {celebrate === null ? children : <Celebration name={celebrate} />}
    </>
  )
}

export const AuthView = () => {
  const auth = useAuth()
  const still = useReducedMotion()
  const [a, setA] = useState<Form>(() =>
    hadSession || auth.ended ? { ...empty, stage: "sign-in", error: auth.ended } : empty,
  )
  const patch = useCallback((p: Partial<Form> | ((a: Form) => Partial<Form>)) => {
    setA((a) => ({ ...a, ...(typeof p === "function" ? p(a) : p) }))
  }, [])
  const refs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({})
  // Native: which server to use; without one, the welcome's buttons ask for it first.
  const [serverOpen, setServerOpen] = useState(false)
  const serverLine = auth.pickable ? <ServerLine onChange={() => setServerOpen(true)} /> : null

  // Errors under their fields; sign-up moves to the step of the first one, which gets the focus.
  const [focus, setFocus] = useState<{ field: Field } | null>(null)
  useEffect(() => {
    if (focus) refs.current[focus.field]?.focus()
  }, [focus])
  const showErrors = (errors: Errors, extra: Partial<Form> = {}) => {
    const first = FIELD_ORDER.find((f) => errors[f] !== undefined) ?? "email"
    patch({ ...extra, step: STEP_1.includes(first) ? 1 : 2, errors, error: null })
    setFocus({ field: first })
  }

  // ---- welcome story ---------------------------------------------------------------------------
  const plays =
    a.stage === "welcome" &&
    (!a.paused || a.heldMs !== null) &&
    !still &&
    !(a.slide === STORY_SLIDES - 1 && a.elapsed >= STORY_MS)
  useEffect(() => {
    if (!plays) return
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const delta = now - last
      last = now
      patch((a) => {
        // Held down: count the hold, not the slide.
        if (a.paused && a.heldMs !== null) return { heldMs: a.heldMs + delta }
        const elapsed = a.elapsed + delta
        if (elapsed < STORY_MS) return { elapsed }
        return a.slide < STORY_SLIDES - 1 ? { slide: a.slide + 1, elapsed: 0 } : { elapsed: STORY_MS }
      })
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [plays, patch])

  const move = useCallback(
    (by: number, tap = false) =>
      patch((a) =>
        tap && (a.heldMs ?? 0) >= STORY_HOLD_MS
          ? { heldMs: null }
          : { slide: Math.min(STORY_SLIDES - 1, Math.max(0, a.slide + by)), elapsed: 0, heldMs: null },
      ),
    [patch],
  )
  const togglePause = useCallback(() => patch((a) => ({ paused: !a.paused, heldMs: null })), [patch])
  useStoryKeys(a.stage === "welcome", move, togglePause)
  /** `left`: released off the slide, so no click follows and the hold is forgotten. */
  const hold = (held: boolean, left = false) =>
    patch((a) => ({ paused: held, heldMs: held ? 0 : left ? null : a.heldMs }))

  // ---- forms -----------------------------------------------------------------------------------
  const open = (stage: Form["stage"]) =>
    auth.pickable && !auth.server ? setServerOpen(true) : patch({ stage, step: 1, errors: {}, error: null })
  const back = () =>
    patch((a) =>
      a.stage === "sign-up" && a.step === 2
        ? { step: 1, error: null }
        : { stage: "welcome", step: 1, errors: {}, error: null },
    )
  const change = (field: Field, value: string) =>
    patch((a) => ({ [field]: value, errors: without(a.errors, field), error: null }))
  const blur = (field: Field) =>
    patch((a) => (a[field] === "" ? {} : { errors: { ...without(a.errors, field), ...pick(formErrors(a), [field]) } }))

  const failed = (e: unknown) => {
    const f = e as Partial<AuthFailed> & { message?: string }
    if (f.field) showErrors({ [f.field]: f.message ?? t("common.error") }, { busy: false })
    else patch({ busy: false, error: f.message ?? t("common.error") })
  }

  const submit = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    if (a.busy) return
    if (a.stage === "sign-in") {
      const errors = signInErrors(a)
      if (Object.keys(errors).length > 0) return showErrors(errors)
      patch({ busy: true, errors: {}, error: null })
      auth.signIn({ email: a.email, password: a.password }).catch(failed)
      return
    }
    const all = signUpErrors(a)
    if (a.step === 1) {
      const errors = pick(all, STEP_1)
      if (Object.keys(errors).length > 0) return showErrors(errors)
      return patch({ step: 2, errors: {}, error: null })
    }
    if (Object.keys(all).length > 0) return showErrors(all)
    patch({ busy: true, errors: {}, error: null })
    const request = signUpRequest(a)
    // A new account gets a moment of celebration first (see SignedIn), unless the system asks for less motion. Set
    // before the call, so the app doesn't flash before it.
    setUi({ celebrate: still ? null : request.displayName })
    auth.signUp(request).then(
      // The account's name as the server keeps it.
      (person) => setUi((u) => (u.celebrate === null ? {} : { celebrate: person.displayName })),
      (e) => {
        setUi({ celebrate: null })
        failed(e)
      },
    )
  }

  const field = (o: { label: string; name: Field; autoComplete: string; hint?: string }) => {
    const error = a.errors[o.name]
    const password = o.name === "password"
    const plain = o.name === "email" || o.name === "handle"
    const errorId = `auth-${o.name}-error`
    const hintId = `auth-${o.name}-hint`
    return (
      <div className="flex flex-col gap-1">
        <label className="text-sm font-medium" htmlFor={`auth-${o.name}`}>
          {o.label}
        </label>
        <div className="relative">
          <input
            ref={(el) => {
              refs.current[o.name] = el
            }}
            id={`auth-${o.name}`}
            name={o.name}
            type={password && !a.showPassword ? "password" : "text"}
            inputMode={o.name === "email" ? "email" : undefined}
            autoComplete={o.autoComplete}
            aria-invalid={error ? "true" : "false"}
            aria-describedby={[error ? errorId : null, o.hint ? hintId : null].filter(Boolean).join(" ") || undefined}
            {...(plain ? { autoCapitalize: "none", spellCheck: false } : {})}
            className={cn(input, error ? "border-[var(--danger)]" : "border-[var(--rule-strong)]", password && "pe-11")}
            value={a[o.name]}
            onChange={(e) => change(o.name, e.currentTarget.value)}
            onBlur={() => blur(o.name)}
          />
          {password ? (
            <button
              type="button"
              aria-label={a.showPassword ? t("onboard.hidePassword") : t("onboard.showPassword")}
              aria-pressed={a.showPassword}
              className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-[var(--muted)] hover:text-[var(--ink)]"
              onClick={() => patch((a) => ({ showPassword: !a.showPassword }))}
            >
              <Eye open={!a.showPassword} />
            </button>
          ) : null}
        </div>
        {error ? (
          <p id={errorId} className="text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
        {o.hint ? (
          <p id={hintId} className="text-xs text-[var(--muted)]">
            {o.hint}
          </p>
        ) : null}
      </div>
    )
  }

  const backButton = (
    <Button variant="ghost" className="h-9" onClick={back}>
      <Icon name="back" size={18} />
      {t("onboard.back")}
    </Button>
  )
  const alert = a.error ? (
    <p role="alert" className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">
      {a.error}
    </p>
  ) : null
  const switchTo = (lead: string, to: "sign-in" | "sign-up", label: string) => (
    <p className="text-center text-sm text-[var(--muted)]">
      {lead}
      <button type="button" className="font-semibold text-[var(--accent)]" onClick={() => open(to)}>
        {label}
      </button>
    </p>
  )
  const card = (label: string, children: ReactNode) => (
    <form aria-label={label} className={cn(frame, "min-h-full gap-5 p-6 md:min-h-0")} onSubmit={submit}>
      {children}
    </form>
  )

  let body: ReactNode
  if (a.stage === "welcome") {
    const last = a.slide === STORY_SLIDES - 1
    const fill = (i: number) => (i < a.slide ? 1 : i > a.slide ? 0 : still ? 1 : Math.min(1, a.elapsed / STORY_MS))
    const [title, text] = slideText[a.slide]!
    body = (
      <section
        aria-label={t("auth.sub")}
        className={cn(frame, "relative h-full overflow-hidden md:h-[min(780px,calc(100dvh-32px))]")}
      >
        <div className="flex gap-1 px-3 pt-3" aria-hidden="true">
          {Array.from({ length: STORY_SLIDES }, (_, i) => (
            <span key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-[var(--rule)]">
              <span className="block h-full bg-[var(--accent)]" style={{ width: `${fill(i) * 100}%` }} />
            </span>
          ))}
        </div>
        <div className="flex h-12 items-center justify-between px-3">
          <img src="/favicon.svg" alt="Nawah" width={28} height={28} className="h-7 w-7" />
          {last ? null : (
            <Button
              variant="ghost"
              className="h-8 px-3"
              onClick={() => patch({ slide: STORY_SLIDES - 1, elapsed: STORY_MS })}
            >
              {t("onboard.skip")}
            </Button>
          )}
        </div>
        <div
          className="relative flex flex-1 flex-col select-none"
          onPointerDown={() => hold(true)}
          onPointerUp={() => hold(false)}
          onPointerLeave={() => hold(false, true)}
          onPointerCancel={() => hold(false, true)}
        >
          <div
            className="flex flex-1 items-center justify-center px-6"
            role="group"
            aria-label={t("onboard.step", { n: a.slide + 1, total: STORY_SLIDES })}
          >
            {/* The web's animation sits on a light tile so its baked-in colours read in dark mode; native draws an icon
                in the theme's colours instead, so its tile follows the theme. */}
            <div
              className={cn(
                "rounded-[28px] p-3 transition-opacity",
                process.env.ONE_PLATFORM === "web" ? "bg-[#f4f4f5]" : "bg-[var(--surface-2)]",
                a.paused && "opacity-85",
              )}
            >
              <Lottie
                name={LOTTIES[a.slide]!}
                loop
                playing={!a.paused}
                still={still}
                className="block size-[min(250px,34dvh)]"
              />
            </div>
          </div>
          <div className="px-6 pb-4 text-center">
            <h1 className="text-2xl font-bold">{t(title)}</h1>
            <p className="mt-2 text-[15px] text-[var(--muted)]">{t(text)}</p>
          </div>
          {/* Tap zones over the slide: the start half goes back, the end half forward (mirrored in Arabic). */}
          <button
            type="button"
            aria-label={t("onboard.back")}
            className="absolute inset-y-0 start-0 w-1/2 cursor-default outline-none"
            onClick={() => move(-1, true)}
          />
          <button
            type="button"
            aria-label={t("onboard.next")}
            className="absolute inset-y-0 end-0 w-1/2 cursor-default outline-none"
            onClick={() => move(1, true)}
          />
        </div>
        <div className="flex flex-col gap-2 px-6 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {serverLine ? <div className="pb-1">{serverLine}</div> : null}
          <Button variant="primary" className="h-11" onClick={() => open("sign-up")}>
            {t("onboard.getStarted")}
          </Button>
          <Button variant="secondary" className="h-11" onClick={() => open("sign-in")}>
            {t("onboard.haveAccount")}
          </Button>
        </div>
      </section>
    )
  } else if (a.stage === "sign-in") {
    body = card(
      t("auth.signIn"),
      <>
        <div className="-ms-2">{backButton}</div>
        <div>
          <h1 className="text-2xl font-bold">{t("onboard.welcomeBack")}</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">{t("auth.sub")}</p>
        </div>
        {field({ label: t("auth.email"), name: "email", autoComplete: "email" })}
        {field({ label: t("auth.password"), name: "password", autoComplete: "current-password" })}
        {alert}
        <Button variant="primary" type="submit" className="h-11" disabled={a.busy}>
          {a.busy ? t("auth.oneMoment") : t("auth.signIn")}
        </Button>
        {switchTo(t("auth.newHere"), "sign-up", t("auth.signUp"))}
        {serverLine}
      </>,
    )
  } else {
    const handle = normalizeHandle(a.handle)
    body = card(
      t("auth.signUp"),
      <>
        <div className="flex items-center justify-between gap-3">
          <div className="-ms-2">{backButton}</div>
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            {t("onboard.step", { n: a.step, total: 2 })}
            <span className="flex gap-1" aria-hidden="true">
              {[1, 2].map((n) => (
                <span
                  key={n}
                  className={cn("h-1.5 w-6 rounded-full", n <= a.step ? "bg-[var(--accent)]" : "bg-[var(--rule)]")}
                />
              ))}
            </span>
          </div>
        </div>
        <div>
          <h1 className="text-2xl font-bold">{a.step === 1 ? t("onboard.accountTitle") : t("onboard.profileTitle")}</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {a.step === 1 ? t("onboard.accountSub") : t("onboard.profileSub")}
          </p>
        </div>
        {a.step === 1 ? (
          <>
            {field({ label: t("auth.email"), name: "email", autoComplete: "email" })}
            {field({ label: t("auth.password"), name: "password", autoComplete: "new-password" })}
          </>
        ) : (
          <>
            {field({ label: t("auth.displayName"), name: "displayName", autoComplete: "name" })}
            {field({
              label: t("onboard.handleOptional"),
              name: "handle",
              autoComplete: "username",
              hint: handle ? t("onboard.handleHint", { handle }) : t("onboard.handleAuto"),
            })}
          </>
        )}
        {alert}
        <Button variant="primary" type="submit" className="h-11" disabled={a.busy}>
          {a.busy ? t("auth.oneMoment") : a.step === 1 ? t("onboard.next") : t("onboard.createAccount")}
        </Button>
        {switchTo(t("auth.haveAccount"), "sign-in", t("auth.signIn"))}
        {serverLine}
      </>,
    )
  }

  // The sheet stays outside the scrolling <main>: on Android, opening it inside scrolled main sideways.
  return (
    <>
      <main className="flex h-full flex-1 items-stretch justify-center overflow-y-auto bg-[var(--surface)] md:items-center md:p-4">
        {body}
      </main>
      {serverOpen ? <ServerSheet open onClose={() => setServerOpen(false)} /> : null}
    </>
  )
}

const Eye = ({ open }: { open: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    width={18}
    height={18}
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
    {open ? null : <path d="M3 3l18 18" />}
  </svg>
)

/** Right after Create account: confetti and a check over "Welcome, {name}!", then the app (on its own, on a click,
 *  or with Escape on the web). */
const Celebration = ({ name }: { name: string }) => {
  const end = useCallback(() => setUi({ celebrate: null }), [])
  useEffect(() => {
    const timer = setTimeout(end, CELEBRATION_MS)
    return () => clearTimeout(timer)
  }, [end])
  useEscape(end)
  return (
    <main
      role="status"
      aria-live="polite"
      className="relative flex h-full flex-1 flex-col items-center justify-center overflow-hidden bg-[var(--bg)] px-6"
      onClick={end}
    >
      <Lottie
        name="celebrate-confetti"
        loop={false}
        playing
        still={false}
        className="pointer-events-none absolute inset-0 size-full"
      />
      <Lottie name="celebrate-success" loop={false} playing still={false} className="relative size-[220px]" />
      <h1 className="enter-rise relative text-center text-2xl font-bold">{t("onboard.welcome", { name })}</h1>
    </main>
  )
}

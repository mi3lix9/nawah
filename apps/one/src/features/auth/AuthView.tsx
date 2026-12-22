// Port of apps/web/src/features/auth/view.ts (+ its update in apps/web/src/app/App.ts): signed out, the welcome story,
// sign in, and sign up in steps. Which screen comes first and which steps sign-up takes follow the server's rules
// (`authFlow` in @nawah/client; specs/server-owner §3, §4, §6). Shown instead of every route while signed out.
import {
  type AuthErrors,
  type AuthFailed,
  type AuthForm,
  canSignUp,
  domainsWords,
  emailCodeInput,
  emailErrors,
  emailIsWayIn,
  firstScreen,
  inviteCodeOf,
  needsInvite,
  RESEND_MS,
  resetErrors,
  settingUp,
  signInFormErrors,
  signInWith,
  STEP_FIELDS,
  stepErrors,
  stepOfErrors,
  type SignUpField,
  type SignUpStep,
  signUpSteps,
  signUpWith,
} from "@nawah/client"
import { type EmailCodePurpose, normalizeHandle, type PageMeta, type Person } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { useAppRoute } from "../../app/nav.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import { Avatar, Button, cn, Icon } from "../../ui/index.ts"
import { StatusRulesAgent } from "../statusRules/StatusRulesAgent.tsx"
import { useNow } from "../stories/data.ts"
import { frame, ServerMark, serverName, ServerTile } from "./Brand.tsx"
import { Lottie } from "./Lottie.tsx"
import { ServerLine, ServerSheet } from "./ServerSheet.tsx"
import { useEscape, useReducedMotion } from "./story.ts"
import { storyStart, Welcome } from "./Welcome.tsx"

interface Form extends AuthForm {
  /** "start": whichever screen the server's rules put first. */
  readonly stage: "start" | "sign-in" | "sign-up" | "forgot"
  /** The sign-up step on screen; null (or one this server doesn't take): the first. */
  readonly step: SignUpStep | null
  /** Sign-up by a work email or an invite, where the server takes both. */
  readonly by: "invite" | "email" | null
  /** "Not the owner?" on an open server that still needs one. */
  readonly notOwner: boolean
  /** Sign-in shows the invite field: the server refused someone outside the workspace. */
  readonly askInvite: boolean
  /** The email the last code went to, for what, and when another may be asked for. */
  readonly sent: { readonly email: string; readonly purpose: EmailCodePurpose; readonly again: number } | null
  /** Forgot password: the code was sent, so it and the new password are next. */
  readonly resetting: boolean
  /** The Group the invite opens, once looked up; null when the invite doesn't work. */
  readonly invited: { readonly code: string; readonly group: PageMeta | null } | null
  readonly showPassword: boolean
  readonly errors: AuthErrors
  /** A failure that names no field on screen. */
  readonly error: string | null
  readonly busy: boolean
}

/** How long the celebration after sign-up plays before the app shows. */
const CELEBRATION_MS = 2400

const without = (errors: AuthErrors, field: SignUpField): AuthErrors => {
  const { [field]: _, ...rest } = errors
  return rest
}

const empty: Form = {
  stage: "start",
  step: null,
  by: null,
  notOwner: false,
  askInvite: false,
  sent: null,
  resetting: false,
  invited: null,
  email: "",
  password: "",
  handle: "",
  displayName: "",
  inviteCode: "",
  setupCode: "",
  emailCode: "",
  showPassword: false,
  errors: {},
  error: null,
  busy: false,
}

const input =
  "h-11 w-full rounded-md border bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)] aria-[invalid=true]:border-[var(--danger)]"
const link = "font-semibold text-[var(--accent)]"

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
  const { info } = auth
  const still = useReducedMotion()
  const route = useAppRoute()
  const linked = route._tag === "Join" ? inviteCodeOf(route.code) : null
  const [story, setStory] = useState(storyStart)
  const [a, setA] = useState<Form>(() => ({
    ...empty,
    inviteCode: linked ?? "",
    ...(hadSession || auth.ended ? { stage: "sign-in", error: auth.ended } : {}),
  }))
  const patch = useCallback((p: Partial<Form> | ((a: Form) => Partial<Form>)) => {
    setA((a) => ({ ...a, ...(typeof p === "function" ? p(a) : p) }))
  }, [])
  const refs = useRef<Partial<Record<SignUpField, HTMLInputElement | null>>>({})
  // Native: which server to use; without one, the welcome's buttons ask for it first.
  const [serverOpen, setServerOpen] = useState(false)
  const serverLine = auth.pickable ? <ServerLine onChange={() => setServerOpen(true)} /> : null

  // ---- where we are ----------------------------------------------------------------------------
  const workspace = info.rules.mode === "workspace"
  const first = firstScreen(info, linked !== null)
  const stage = a.stage === "start" ? first : a.stage
  const steps = signUpSteps(info, a)
  const step = a.step && steps.includes(a.step) ? a.step : steps[0]!
  const at = steps.indexOf(step)
  const setup = settingUp(info, a.notOwner)
  const askInvite = a.askInvite && !setup

  // Errors under their fields; sign-up moves to the step of the first one, which gets the focus.
  const [focus, setFocus] = useState<{ field: SignUpField } | null>(null)
  useEffect(() => {
    if (focus) refs.current[focus.field]?.focus()
  }, [focus])
  const showErrors = (errors: AuthErrors, extra: Partial<Form> = {}) => {
    const to = stage === "sign-up" ? stepOfErrors(steps, errors) : null
    patch({ ...extra, ...(to ? { step: to } : {}), errors, error: null, busy: false })
    const shown: ReadonlyArray<SignUpField> = to
      ? STEP_FIELDS[to]
      : ["email", "emailCode", "password", ...SIGN_IN_CODES]
    const field = shown.find((f) => errors[f] !== undefined)
    if (field) setFocus({ field })
  }
  const failed = (e: unknown) => {
    const f = e as Partial<AuthFailed> & { message?: string }
    const message = f.message ?? t("common.error")
    if (stage === "sign-in" && !setup && needsInvite(f)) return showErrors({ inviteCode: message }, { askInvite: true })
    const onScreen =
      stage === "sign-up"
        ? steps.flatMap((s) => STEP_FIELDS[s])
        : stage === "forgot"
          ? (["email", "emailCode", "password"] as const)
          : (["email", "password", ...(setup ? (["setupCode"] as const) : [])] as const)
    if (!f.field || !(onScreen as ReadonlyArray<SignUpField>).includes(f.field))
      return patch({ busy: false, error: message })
    showErrors({ [f.field]: message }, stage === "forgot" && f.field === "email" ? { resetting: false } : {})
  }

  // The Group behind an invite link shows at once; a typed code is looked up on Continue.
  const { invitePreview } = auth
  const lookUp = useCallback(
    (code: string) =>
      invitePreview(code).then((group) => {
        patch({ invited: { code, group } })
        return group
      }),
    [invitePreview, patch],
  )
  const looks = linked !== null && steps.includes("invite")
  useEffect(() => {
    if (looks) lookUp(linked).catch(() => {})
  }, [looks, linked, lookUp])

  // ---- moving ----------------------------------------------------------------------------------
  const open = (to: Form["stage"], extra: Partial<Form> = {}) =>
    auth.pickable && !auth.server
      ? setServerOpen(true)
      : patch({ stage: to, step: null, resetting: false, emailCode: "", errors: {}, error: null, ...extra })
  const back = () =>
    stage === "sign-up" && at > 0
      ? patch({ step: steps[at - 1]!, errors: {}, error: null })
      : stage === "forgot"
        ? a.resetting
          ? patch({ resetting: false, errors: {}, error: null })
          : open("sign-in")
        : open("start")
  const canGoBack = stage !== first || (stage === "sign-up" && at > 0)

  const change = (field: SignUpField, value: string) =>
    patch((a) => ({
      [field]: field === "emailCode" ? emailCodeInput(value) : value,
      errors: without(a.errors, field),
      error: null,
    }))
  const errorsNow = (a: Form): AuthErrors =>
    stage === "sign-up"
      ? stepErrors(info, step, a)
      : stage === "sign-in"
        ? signInFormErrors(info, a.notOwner, askInvite, a)
        : a.resetting
          ? resetErrors(a)
          : emailErrors(a)
  const blur = (field: SignUpField) =>
    patch((a) => {
      if (a[field] === "") return {}
      const error = errorsNow(a)[field]
      return { errors: { ...without(a.errors, field), ...(error ? { [field]: error } : {}) } }
    })

  /** Emails a code, then `next`. Going back and on again within the wait uses the one already sent. */
  const sendCode = (purpose: EmailCodePurpose, next: Partial<Form>) => {
    const email = a.email.trim()
    if (a.sent?.email === email && a.sent.purpose === purpose && a.sent.again > Date.now())
      return patch({ ...next, errors: {}, error: null })
    patch({ busy: true, errors: {}, error: null })
    auth
      .emailCode({ email, purpose })
      .then(() =>
        patch({ ...next, busy: false, emailCode: "", sent: { email, purpose, again: Date.now() + RESEND_MS } }),
      )
      .catch(failed)
  }
  /** Signs in or up. When that also joins a Group, its invite page opens the Group instead of asking again. */
  const enter = (call: () => Promise<Person>, invite: string | undefined) => {
    patch({ busy: true, errors: {}, error: null })
    if (linked !== null) setUi({ joined: invite ?? (workspace ? linked : null) })
    return call().catch((e) => {
      setUi({ joined: null, celebrate: null })
      failed(e)
    })
  }

  const submit = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    if (a.busy) return
    const errors = errorsNow(a)
    if (Object.keys(errors).length > 0) return showErrors(errors)
    if (stage === "sign-in") {
      const request = signInWith(info, a.notOwner, a)
      return void enter(() => auth.signIn(request), request.inviteCode)
    }
    if (stage === "forgot") {
      if (!a.resetting) return sendCode("reset", { resetting: true })
      return void enter(
        () => auth.resetPassword({ email: a.email.trim(), code: a.emailCode, password: a.password }),
        undefined,
      )
    }
    const next = steps[at + 1]
    if (next !== undefined) {
      const go = { step: next, errors: {}, error: null, busy: false }
      if (step === "workEmail") return sendCode("sign-up", go)
      const code = step === "invite" ? inviteCodeOf(a.inviteCode) : null
      if (code === null || a.invited?.code === code)
        return code !== null && a.invited?.group === null ? showErrors({ inviteCode: t("auth.inviteDead") }) : patch(go)
      patch({ busy: true })
      // A preview that can't load stops nobody: the server checks the invite again at the end.
      return void lookUp(code).then(
        (group) => (group === null ? showErrors({ inviteCode: t("auth.inviteDead") }) : patch(go)),
        () => patch(go),
      )
    }
    const all = steps.reduce<AuthErrors>((x, s) => ({ ...x, ...stepErrors(info, s, a) }), {})
    if (Object.keys(all).length > 0) return showErrors(all)
    const request = signUpWith(steps, a)
    // A new account gets a moment of celebration first (see SignedIn), unless the system asks for less motion. Set
    // before the call, so the app doesn't flash before it.
    setUi({ celebrate: still ? null : request.displayName })
    void enter(
      () =>
        auth.signUp(request).then((person) => {
          // The account's name as the server keeps it.
          setUi((u) => (u.celebrate === null ? {} : { celebrate: person.displayName }))
          return person
        }),
      request.inviteCode,
    )
  }

  // ---- parts -----------------------------------------------------------------------------------
  const field = (o: {
    label: string
    name: SignUpField
    autoComplete: string
    hint?: string
    placeholder?: string
  }) => {
    const error = a.errors[o.name]
    const password = o.name === "password"
    const plain = !password && o.name !== "displayName"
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
            inputMode={o.name === "email" ? "email" : o.name === "emailCode" ? "numeric" : undefined}
            autoComplete={o.autoComplete}
            placeholder={o.placeholder}
            aria-invalid={error ? "true" : "false"}
            aria-describedby={[error ? errorId : null, o.hint ? hintId : null].filter(Boolean).join(" ") || undefined}
            {...(plain ? { autoCapitalize: "none", spellCheck: false } : {})}
            className={cn(
              input,
              error ? "border-[var(--danger)]" : "border-[var(--rule-strong)]",
              password && "pe-11",
              o.name === "emailCode" && "text-center text-lg tracking-[0.4em] tabular-nums",
            )}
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
  const email = () => field({ label: t("auth.email"), name: "email", autoComplete: "email" })
  const setupCode = () =>
    field({ label: t("auth.setupCode"), name: "setupCode", autoComplete: "off", hint: t("auth.setupCodeHint") })
  const inviteCode = () =>
    field({
      label: t("auth.inviteCode"),
      name: "inviteCode",
      autoComplete: "off",
      ...(a.errors.inviteCode ? {} : { hint: t("auth.inviteHint") }),
    })
  const emailCode = (purpose: EmailCodePurpose) => (
    <>
      {field({ label: t("auth.emailCode"), name: "emailCode", autoComplete: "one-time-code" })}
      <Resend at={a.sent?.again ?? 0} busy={a.busy} send={() => sendCode(purpose, {})} />
    </>
  )

  const backButton = canGoBack ? (
    <div className="-ms-2">
      <Button variant="ghost" className="h-9" onClick={back}>
        <Icon name="back" size={18} />
        {t("onboard.back")}
      </Button>
    </div>
  ) : null
  const alert = a.error ? (
    <p role="alert" className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">
      {a.error}
    </p>
  ) : null
  const primary = (label: string) => (
    <Button variant="primary" type="submit" className="h-11" disabled={a.busy}>
      {a.busy ? t("auth.oneMoment") : label}
    </Button>
  )
  const line = (lead: string, label: string, onClick: () => void) => (
    <p className="text-center text-sm text-[var(--muted)]">
      {lead}
      <button type="button" className={link} onClick={onClick}>
        {label}
      </button>
    </p>
  )
  /** Another way through this screen, under its main button. */
  const other = (label: string, extra: Partial<Form>) => (
    <Button
      variant="secondary"
      className="h-11"
      onClick={() => patch({ step: null, errors: {}, error: null, ...extra })}
    >
      {label}
    </Button>
  )
  const title = (words: string, sub: string | null) => (
    <div className="min-w-0">
      <h1 className="text-2xl font-bold break-words">{words}</h1>
      {sub ? <p className="mt-1 text-sm text-[var(--muted)]">{sub}</p> : null}
    </div>
  )
  const branded = info.name !== null || info.rules.logoUrl !== null
  // A workspace leads with its logo; elsewhere a server that has a name shows it small.
  const brand = (lead: boolean) =>
    lead && workspace ? <ServerTile info={info} /> : branded && !workspace ? <ServerMark info={info} /> : null
  const card = (label: string, children: ReactNode) => (
    <form aria-label={label} className={cn(frame, "min-h-full gap-5 p-6 md:min-h-0")} onSubmit={submit}>
      {children}
    </form>
  )
  const name = info.name === null ? serverName(info) : iso(info.name)

  let body: ReactNode
  if (stage === "welcome") {
    body = (
      <Welcome
        state={story}
        set={setStory}
        info={info}
        serverLine={serverLine}
        onSignUp={() => open("sign-up")}
        onSignIn={() => open("sign-in")}
      />
    )
  } else if (stage === "sign-in") {
    const led = workspace || first === "sign-in"
    body = card(
      t("auth.signIn"),
      <>
        {backButton}
        {brand(true)}
        {setup
          ? title(t("auth.setUp", { name }), t("auth.setUpSub"))
          : led
            ? title(t("auth.signInServer", { name }), null)
            : title(t("onboard.welcomeBack"), t("auth.sub"))}
        {setup ? setupCode() : null}
        {email()}
        {field({ label: t("auth.password"), name: "password", autoComplete: "current-password" })}
        {askInvite ? inviteCode() : null}
        {alert}
        {primary(t("auth.signIn"))}
        {info.rules.email ? (
          <p className="text-center text-sm">
            <button type="button" className={link} onClick={() => open("forgot", { password: "" })}>
              {t("auth.forgot")}
            </button>
          </p>
        ) : null}
        {canSignUp(info, a.notOwner) ? (
          line(t("auth.newHere"), t("auth.signUp"), () => open("sign-up"))
        ) : (
          <p className="text-center text-sm text-[var(--muted)]">{t("auth.closed")}</p>
        )}
        {serverLine}
      </>,
    )
  } else if (stage === "forgot") {
    body = card(
      t("auth.resetTitle"),
      <>
        {backButton}
        {brand(true)}
        {a.resetting
          ? title(t("auth.checkEmail"), t("auth.codeSent", { email: iso(a.email.trim()) }))
          : title(t("auth.resetTitle"), t("auth.resetSub"))}
        {a.resetting ? (
          <>
            {emailCode("reset")}
            {field({ label: t("auth.newPassword"), name: "password", autoComplete: "new-password" })}
          </>
        ) : (
          email()
        )}
        {alert}
        {primary(a.resetting ? t("auth.resetDone") : t("auth.sendCode"))}
        {serverLine}
      </>,
    )
  } else {
    const handle = normalizeHandle(a.handle)
    const group = a.invited?.code === inviteCodeOf(a.inviteCode) ? a.invited?.group : null
    const join = t("auth.joinServer", { name })
    const views: Record<SignUpStep, () => ReactNode> = {
      setup: () => (
        <>
          {title(t("auth.setUp", { name }), t("auth.setUpSub"))}
          {setupCode()}
        </>
      ),
      invite: () => (
        <>
          {title(join, null)}
          {group ? <InvitedTo group={group} /> : null}
          {inviteCode()}
        </>
      ),
      workEmail: () => (
        <>
          {title(join, null)}
          {field({
            label: t("auth.workEmail"),
            name: "email",
            autoComplete: "email",
            placeholder: `name@${info.rules.emailDomains[0]}`,
            hint: t("auth.workEmailHint", { domains: domainsWords(info) }),
          })}
        </>
      ),
      code: () => (
        <>
          {title(t("auth.checkEmail"), t("auth.codeSent", { email: iso(a.email.trim()) }))}
          {emailCode("sign-up")}
        </>
      ),
      account: () => (
        <>
          {title(at === 0 && workspace ? join : t("onboard.accountTitle"), t("onboard.accountSub"))}
          {/* A proven email stays as it is: another one would need its own code. */}
          {steps.includes("code") ? (
            <p dir="ltr" className="truncate rounded-md bg-[var(--surface-2)] px-3 py-2.5 text-[15px] rtl:text-end">
              {a.email.trim()}
            </p>
          ) : (
            email()
          )}
          {field({ label: t("auth.password"), name: "password", autoComplete: "new-password" })}
        </>
      ),
      profile: () => (
        <>
          {title(t("onboard.profileTitle"), t("onboard.profileSub"))}
          {field({ label: t("auth.displayName"), name: "displayName", autoComplete: "name" })}
          {field({
            label: t("onboard.handleOptional"),
            name: "handle",
            autoComplete: "username",
            hint: handle ? t("onboard.handleHint", { handle }) : t("onboard.handleAuto"),
          })}
        </>
      ),
    }
    body = card(
      t("auth.signUp"),
      <>
        <div className="flex min-h-9 items-center justify-between gap-3">
          {backButton ?? brand(true)}
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            {t("onboard.step", { n: at + 1, total: steps.length })}
            <span className="flex gap-1" aria-hidden="true">
              {steps.map((s, i) => (
                <span
                  key={s}
                  className={cn("h-1.5 w-6 rounded-full", i <= at ? "bg-[var(--accent)]" : "bg-[var(--rule)]")}
                />
              ))}
            </span>
          </div>
        </div>
        {backButton ? brand(at === 0) : null}
        {views[step]()}
        {alert}
        {primary(
          step === "profile"
            ? t("onboard.createAccount")
            : step === "workEmail"
              ? t("auth.sendCode")
              : t(STEP_FIELDS[step].length === 1 ? "auth.continue" : "onboard.next"),
        )}
        {step === "invite" && emailIsWayIn(info) ? other(t("auth.useWorkEmail"), { by: "email" }) : null}
        {step === "workEmail" ? other(t("auth.useInvite"), { by: "invite" }) : null}
        {setup && !workspace && info.rules.signUp !== "closed"
          ? line(t("auth.notOwner"), t("auth.signUp"), () => open("sign-up", { notOwner: true }))
          : null}
        {line(t("auth.haveAccount"), t("auth.signIn"), () => open("sign-in"))}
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

/** The codes sign-in may ask for, after its email and password. */
const SIGN_IN_CODES: ReadonlyArray<SignUpField> = ["setupCode", "inviteCode"]

/** The Group an invite opens. */
const InvitedTo = ({ group }: { group: PageMeta }) => (
  <div className="flex items-center gap-3 rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-3">
    <Avatar name={group.title} color={colorFor(group.title)} shape="square" size={44} photo={group.image} />
    <p className="min-w-0">
      <span className="block text-xs text-[var(--muted)]">{t("join.invited")}</span>
      <span dir="auto" className="block truncate font-semibold">
        {group.title}
      </span>
    </p>
  </div>
)

/** "Send a new code", once the wait since the last one is over. */
const Resend = ({ at, busy, send }: { at: number; busy: boolean; send: () => void }) => {
  const now = useNow(1000)
  const wait = Math.ceil((at - now) / 1000)
  return wait > 0 ? (
    <p className="-mt-3 text-sm text-[var(--muted)] tabular-nums">{t("auth.resendIn", { seconds: wait })}</p>
  ) : (
    <button type="button" className={cn(link, "-mt-3 self-start text-sm")} disabled={busy} onClick={send}>
      {t("auth.resend")}
    </button>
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

// What the signed-out pages know and do: which page is on screen, what is typed, and the calls. The order of the pages
// follows the server's rules (`authFlow` in @nawah/client; specs/server-owner §3, §4, §6). Views: AuthView.tsx.
import {
  type AuthErrors,
  type AuthFailed,
  type AuthForm,
  emailCodeInput,
  emailErrors,
  firstScreen,
  type Invite,
  inviteCodeOf,
  inviteEndWords,
  type InviteView,
  mustTick,
  invitePath,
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
import type { EmailCodePurpose, Person, MyDecision } from "@nawah/contracts"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { homeHref, replace, useAppRoute } from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"

export type Stage = "start" | "sign-in" | "sign-up" | "forgot" | "out"

export interface Form extends AuthForm {
  /** "start": whichever page the server's rules put first. */
  readonly stage: Stage
  /** The sign-up step on screen; null (or one this server doesn't take): the first. */
  readonly step: SignUpStep | null
  /** Sign-up by a work email or an invite, where the server takes both. */
  readonly by: "invite" | "email" | null
  /** "Not the owner?" on an open server that still needs one. */
  readonly notOwner: boolean
  /** They pressed Join on their invite. */
  readonly accepted: boolean
  /** Sign-in shows the invite field: the server refused someone who isn't in the workspace. */
  readonly askInvite: boolean
  /** They choose their own handle. */
  readonly ownHandle: boolean
  /** The email the last code went to, for what, and when another may be asked for. */
  readonly sent: { readonly email: string; readonly purpose: EmailCodePurpose; readonly again: number } | null
  /** Forgotten password: the code was sent, so it and the new password are next. */
  readonly resetting: boolean
  readonly errors: AuthErrors
  /** A failure that names no field on screen. `offline`: trying again may be all it takes. */
  readonly error: { readonly text: string; readonly offline: boolean } | null
  /** Signed in right, and banned: why. */
  readonly ban: MyDecision | null
  readonly busy: boolean
  /** They pressed the button without "I am 16 or older". */
  readonly unticked: boolean
}

const empty: Form = {
  stage: "start",
  step: null,
  by: null,
  notOwner: false,
  accepted: false,
  askInvite: false,
  ownHandle: false,
  sent: null,
  resetting: false,
  email: "",
  password: "",
  handle: "",
  displayName: "",
  inviteCode: "",
  setupCode: "",
  emailCode: "",
  errors: {},
  error: null,
  ban: null,
  busy: false,
  oldEnough: false,
  unticked: false,
}

const without = (errors: AuthErrors, field: SignUpField): AuthErrors => {
  const { [field]: _, ...rest } = errors
  return rest
}

/** Someone who signed out (or whose session ended) has an account: they don't see the welcome again. */
let hadSession = false
export const sessionStarted = () => void (hadSession = true)

/** What an invite link opens. `asking`: the server hasn't said yet. `silent`: it didn't answer. */
export type Preview = InviteView | "asking" | "silent"

const INVITES = { Join: "group", ChannelInvite: "channel", PersonInvite: "person" } as const

/** The invite in the address, and what it opens. */
const useLinked = () => {
  const { inviteView, reached } = useAuth()
  const route = useAppRoute()
  const { kind, code } =
    route._tag === "Join" || route._tag === "ChannelInvite" || route._tag === "PersonInvite"
      ? { kind: INVITES[route._tag], code: route.code }
      : { kind: null, code: null }
  const linked = useMemo(
    (): Pick<Invite, "kind" | "code"> | null => (kind && code !== null ? { kind, code } : null),
    [kind, code],
  )
  const [known, setKnown] = useState<{ readonly of: typeof linked; readonly preview: Preview } | null>(null)
  // Asked again when the server is back.
  useEffect(() => {
    if (!linked) return
    let live = true
    const say = (preview: Preview) => live && setKnown({ of: linked, preview })
    inviteView(linked).then(say, () => say("silent"))
    return () => {
      live = false
    }
  }, [linked, inviteView, reached])
  return { linked, preview: known !== null && known.of === linked ? known.preview : ("asking" as const) }
}

export const useStart = () => {
  const auth = useAuth()
  const { info } = auth
  const { linked, preview } = useLinked()
  const [a, setA] = useState<Form>(() => ({
    ...empty,
    ...(auth.ended ? { stage: "sign-in" } : hadSession ? { stage: "out" } : {}),
  }))
  const patch = useCallback((p: Partial<Form>) => setA((a) => ({ ...a, ...p })), [])
  // A phone without a server yet: the welcome's buttons ask for it first.
  const [serverOpen, setServerOpen] = useState(false)

  // Signed out on purpose: the next person starts at the chats, not on the page this one left.
  const [left] = useState(a.stage === "out")
  useEffect(() => {
    if (left) void replace(homeHref)
  }, [left])

  // ---- where we are ----------------------------------------------------------------------------
  /** What they pressed Join on. */
  const going = a.accepted && typeof preview === "object" && preview._tag === "Works" ? preview : null
  // A Group's invite lets them into the server too; a Channel's or a person's doesn't.
  const invited = going !== null && linked?.kind === "group"
  const first = firstScreen(info, linked !== null && !a.accepted)
  // A link opened on the "Signed out" page shows what it opens.
  const stage = a.stage === "start" || (a.stage === "out" && first === "invite") ? first : a.stage
  const steps = signUpSteps(info, { by: a.by, notOwner: a.notOwner, invited })
  const step = a.step && steps.includes(a.step) ? a.step : steps[0]!
  const at = steps.indexOf(step)
  const setup = settingUp(info, a.notOwner)
  const askInvite = a.askInvite && !setup
  /** What is sent: the invite in the address is the one that counts once Join was pressed. */
  const form = useMemo(() => (invited ? { ...a, inviteCode: linked.code } : a), [a, invited, linked])

  /** The fields on screen, in order. */
  const fields: ReadonlyArray<SignUpField> =
    stage === "sign-up"
      ? step === "profile"
        ? a.ownHandle
          ? ["displayName", "handle"]
          : ["displayName"]
        : STEP_FIELDS[step]
      : stage === "forgot"
        ? a.resetting
          ? ["emailCode", "password"]
          : ["email"]
        : [
            ...(setup ? (["setupCode"] as const) : []),
            "email",
            "password",
            ...(askInvite ? (["inviteCode"] as const) : []),
          ]

  // ---- focus -----------------------------------------------------------------------------------
  const refs = useRef<Partial<Record<SignUpField, HTMLInputElement | null>>>({})
  const now = useRef({ a, fields })
  now.current = { a, fields }
  const page = `${stage} ${step} ${a.resetting} ${a.ownHandle} ${askInvite}`
  // A page opens in its first field that still needs something, also when it opens because of an error.
  const [errorAt, setErrorAt] = useState(0)
  useEffect(() => {
    const { a, fields } = now.current
    const field = fields.find((f) => a.errors[f]) ?? fields.find((f) => a[f] === "") ?? fields[0]
    if (field) refs.current[field]?.focus()
  }, [page, errorAt])

  // ---- failures --------------------------------------------------------------------------------
  const showErrors = (errors: AuthErrors, extra: Partial<Form> = {}) => {
    const to = stage === "sign-up" && !extra.stage ? stepOfErrors(steps, errors) : null
    patch({
      ...extra,
      ...(to ? { step: to } : {}),
      ...(errors.handle ? { ownHandle: true } : {}),
      errors,
      error: null,
      busy: false,
    })
    setErrorAt((n) => n + 1)
  }
  const failed = (e: unknown) => {
    const f = e as Partial<AuthFailed>
    if (f.ban) return patch({ busy: false, ban: f.ban, error: null })
    const text = f.message ?? t("common.error")
    if (f.code === "needs-invite") return showErrors({ inviteCode: text }, { stage: "sign-in", askInvite: true })
    // The door tried this password already: it is another one's account, or theirs with another password.
    if (f.code === "email-taken") return showErrors({ password: text }, { stage: "sign-in", password: "" })
    if (f.code === "policies-changed") {
      // The policies are newer than this page: show those, and ask again.
      void auth.learn()
      return patch({ busy: false, oldEnough: false, error: { text, offline: false } })
    }
    if (f.code === "wrong-password") return showErrors({ password: text })
    const shown = stage === "sign-up" ? steps.flatMap((s) => STEP_FIELDS[s]) : fields
    if (f.field && shown.includes(f.field)) return showErrors({ [f.field]: text })
    if (f.field === "email" && stage === "forgot") return showErrors({ email: text }, { resetting: false })
    patch({ busy: false, error: { text, offline: f.code === "unreachable" } })
  }

  // ---- moving ----------------------------------------------------------------------------------
  const open = (to: Stage, extra: Partial<Form> = {}) =>
    auth.pickable && !auth.server
      ? setServerOpen(true)
      : patch({ stage: to, step: null, resetting: false, emailCode: "", errors: {}, error: null, ...extra })
  /** Leaves the invite behind; what comes next follows the server's rules. */
  const forget = () => {
    void replace(homeHref)
    open("start", { accepted: false })
  }
  const toStart = () => open("start", { accepted: false, by: null, askInvite: false })
  const goBack = () =>
    stage === "sign-up" && at > 0
      ? patch({ step: steps[at - 1]!, errors: {}, error: null })
      : stage === "forgot"
        ? a.resetting
          ? patch({ resetting: false, errors: {}, error: null })
          : open("sign-in")
        : a.by !== null
          ? patch({ by: null, step: null, errors: {}, error: null })
          : toStart()
  const canGoBack = (stage !== first && a.stage !== "out") || (stage === "sign-up" && (at > 0 || a.by !== null))

  const change = (field: SignUpField, value: string) =>
    setA((a) => ({
      ...a,
      [field]: field === "emailCode" ? emailCodeInput(value) : value,
      errors: without(a.errors, field),
      error: null,
    }))

  // ---- calls -----------------------------------------------------------------------------------
  const errorsNow = (): AuthErrors =>
    stage === "sign-up"
      ? stepErrors(info, step, form)
      : stage === "sign-in"
        ? signInFormErrors(info, a.notOwner, askInvite, form)
        : a.resetting
          ? resetErrors(form)
          : emailErrors(form)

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

  /** Signs in or up. An invite that was accepted here is then joined without asking again (features/join). */
  const enter = (call: () => Promise<Person>, otherwise: (e: unknown) => void = failed, signedUp = false) => {
    patch({ busy: true, errors: {}, error: null })
    // A phone's keyboard would stay up over the first page of the app. An error brings it back with its field.
    if (process.env.ONE_PLATFORM !== "web") for (const f of fields) refs.current[f]?.blur()
    setUi({ joined: a.accepted && linked ? { code: linked.code, signedUp } : null })
    call().catch((e) => {
      setUi({ joined: null })
      otherwise(e)
    })
  }

  /** The door: an email and password that exist sign in; a new pair goes on to the name. */
  const knock = (next: Partial<Form>) => {
    const request = signInWith(info, a.notOwner, form)
    enter(
      () => auth.signIn(request),
      (e) => ((e as Partial<AuthFailed>).code === "wrong-password" ? patch(next) : failed(e)),
    )
  }

  /** Looks up an invite someone typed, then goes on as if they had opened its link. */
  const acceptTyped = (code: string) => {
    patch({ busy: true, errors: {}, error: null })
    auth.inviteView({ kind: "group", code }).then((view) => {
      if (view._tag === "Dead") return showErrors({ inviteCode: inviteEndWords(view.why) })
      void replace(invitePath({ kind: "group", code }))
      patch({ stage: "sign-up", step: null, accepted: true, busy: false })
    }, failed)
  }

  const submit = () => {
    if (a.busy) return
    const errors = errorsNow()
    if (Object.keys(errors).length > 0) return showErrors(errors)
    if (stage === "sign-in") {
      const request = signInWith(info, a.notOwner, form)
      return enter(() => auth.signIn(request))
    }
    if (stage === "forgot") {
      if (!a.resetting) return sendCode("reset", { resetting: true })
      return enter(() => auth.resetPassword({ email: a.email.trim(), code: a.emailCode, password: a.password }))
    }
    const next = steps[at + 1]
    if (next !== undefined) {
      const go = { step: next, errors: {}, error: null, busy: false }
      if (step === "workEmail") return sendCode("sign-up", go)
      if (step === "invite") return acceptTyped(inviteCodeOf(a.inviteCode)!)
      return step === "account" ? knock(go) : patch(go)
    }
    const all = steps.reduce<AuthErrors>((x, s) => ({ ...x, ...stepErrors(info, s, form) }), {})
    if (Object.keys(all).length > 0) return showErrors(all)
    if (mustTick(info, form)) return patch({ unticked: true })
    enter(
      () =>
        auth.signUp(signUpWith(info, steps, invited, form)).then((person) => {
          setUi({ firstRun: person.id })
          if (!linked) void replace(homeHref)
          return person
        }),
      failed,
      true,
    )
  }

  /** Enter in a field that isn't the last goes to the next one, as the phone's Next key says. */
  const nextField = (field: SignUpField) => {
    const next = fields[fields.indexOf(field) + 1]
    if (next === undefined) return false
    refs.current[next]?.focus()
    return true
  }

  return {
    auth,
    info,
    a,
    patch,
    linked,
    preview,
    going,
    stage,
    steps,
    step,
    setup,
    askInvite,
    fields,
    refs,
    serverOpen,
    setServerOpen,
    open,
    forget,
    goBack,
    canGoBack,
    change,
    submit,
    sendCode,
    nextField,
  }
}
export type Start = ReturnType<typeof useStart>

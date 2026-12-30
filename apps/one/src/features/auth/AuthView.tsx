// Signed out: the invite, the welcome, signing in and up, a forgotten password. Shown instead of every route; the
// address stays, so it opens after signing in. What the pages do is in useStart.ts.
import { AccountDeleted, DeleteAccountStart, DeleteFromOutside } from "./DeleteAccount.tsx"
import { canSignUp, domainsWords, emailIsWayIn, handleIdeas, type SignUpField } from "@nawah/client"
import type { EmailCodePurpose } from "@nawah/contracts"
import { type ComponentProps, type ReactNode, useEffect, useState } from "react"
import { useAppRoute } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useAuth } from "../../session/provider.tsx"
import { Button, Field, Icon, IconButton } from "../../ui/index.ts"
import { DeadInvite, InvitePage, OpeningInvite } from "../join/InvitePage.tsx"
import { Agree, Agreed } from "../policies/Agree.tsx"
import { usePush } from "../onboarding/usePush.ts"
import { StatusRulesAgent } from "../statusRules/StatusRulesAgent.tsx"
import { useNow } from "../stories/data.ts"
import { Banned } from "../reports/index.ts"
import { ServerLine, ServerSheet } from "./ServerSheet.tsx"
import { Joining, Line, serverName, ServerTile, StartIcon, StartPage, TextButton } from "./StartPage.tsx"
import { sessionStarted, type Start, useStart } from "./useStart.ts"
import { Welcome } from "./Welcome.tsx"

/** Signed in: the app, and what runs beside it. */
export const SignedIn = ({ children }: { children: ReactNode }) => {
  sessionStarted()
  usePush()
  return (
    <>
      <StatusRulesAgent />
      <Agreed>{children}</Agreed>
    </>
  )
}

export const AuthView = () => {
  const s = useStart()
  return (
    <>
      <Page s={s} />
      {s.serverOpen ? <ServerSheet open onClose={() => s.setServerOpen(false)} /> : null}
    </>
  )
}

const Page = ({ s }: { s: Start }) => {
  const route = useAppRoute()
  const { stage, info } = s
  const line = s.auth.pickable ? <ServerLine onChange={() => s.setServerOpen(true)} /> : null
  const deleting = route._tag === "SettingsPage" && route.page === "delete-account"
  if (s.auth.deleted)
    return (
      <AccountDeleted
        info={info}
        onLeave={() => {
          s.auth.afterDeleted()
          s.forget()
        }}
      />
    )
  if (s.a.ban)
    return (
      <Banned
        info={info}
        ban={s.a.ban}
        email={s.a.email}
        password={s.a.password}
        onLeave={() => s.patch({ ban: null, password: "" })}
      />
    )
  // A silent server is said before anything is asked for. Later pages keep what was typed and say it there.
  if (s.a.stage === "start" && !s.a.accepted && (!s.auth.reached || (s.linked && s.preview === "silent")))
    return <ServerDown onRetry={s.auth.retry} invited={s.linked !== null} line={line} />
  if (s.a.stage === "start" && route._tag === "NotFound")
    return (
      <StartPage
        info={info}
        words
        language
        art={<StartIcon name="search" />}
        title={t("start.lostTitle")}
        sub={t("start.lostSub")}
        acts={
          <Button variant="main" wide onClick={s.forget}>
            {t("start.toStart")}
          </Button>
        }
      />
    )
  if (deleting && s.a.stage === "start") return <DeleteAccountStart info={info} onSignIn={() => s.open("sign-in")} />
  switch (stage) {
    case "invite":
      return typeof s.preview === "string" ? (
        <OpeningInvite info={info} />
      ) : s.preview._tag === "Dead" ? (
        <DeadInvite
          info={info}
          kind={s.linked!.kind}
          problem={s.preview.why}
          onLeave={s.forget}
          line={<Line words={t("start.already")} label={t("start.signIn")} onClick={() => s.open("sign-in")} />}
        />
      ) : (
        <InvitePage
          info={info}
          kind={s.linked!.kind}
          view={s.preview}
          onJoin={() => s.open("sign-up", { accepted: true })}
          // A link opens this page first: Back leaves the invite for the server's own start.
          onBack={s.forget}
          line={line}
        />
      )
    case "welcome":
      return (
        <Welcome info={info} serverLine={line} onStart={() => s.open("sign-up")} onSignIn={() => s.open("sign-in")} />
      )
    case "out":
      return (
        <StartPage
          info={info}
          words
          language
          art={<StartIcon name="check" />}
          title={t("start.outTitle")}
          sub={t("start.outSub")}
          acts={
            <>
              <Button variant="main" wide onClick={() => s.open("sign-in")}>
                {t("start.signIn")}
              </Button>
              {line}
            </>
          }
        />
      )
    case "sign-in":
      return <SignIn s={s} line={line} deleting={deleting && info.accountDeletion} />
    case "forgot":
      return <Forgot s={s} />
    case "sign-up":
      return <SignUp s={s} line={line} />
  }
}

/** The server doesn't answer. It is asked again by itself; the button asks now. */
export const ServerDown = ({ onRetry, invited, line }: { onRetry: () => void; invited: boolean; line: ReactNode }) => {
  const { info } = useAuth()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => setBusy(false), 1500)
    return () => clearTimeout(timer)
  }, [busy])
  return (
    <StartPage
      info={info}
      words
      alert
      language
      art={<StartIcon name="offline" warn />}
      title={t("start.downTitle")}
      sub={t(invited ? "start.downInvite" : "start.downSub")}
      acts={
        <>
          <Button
            variant="main"
            wide
            busy={busy}
            onClick={() => {
              setBusy(true)
              onRetry()
            }}
          >
            {t("start.tryAgain")}
          </Button>
          {line}
        </>
      }
    />
  )
}

/** A sentence over the fields: why this page is here, or a failure that belongs to no field. */
const Notice = ({ text, icon = "info", alert }: { text: string; icon?: "info" | "offline"; alert?: boolean }) => (
  <div
    role={alert ? "alert" : "status"}
    className="flex items-start gap-3 rounded-control bg-warn-soft px-4 py-3 text-sub text-ink"
  >
    <Icon name={icon} size={20} className="text-warn" />
    <span className="min-w-0 flex-1 wrap-anywhere">{text}</span>
  </div>
)
const Failure = ({ s }: { s: Start }) =>
  s.a.error ? <Notice alert icon={s.a.error.offline ? "offline" : "info"} text={s.a.error.text} /> : null

/** One field of the form: its keyboard, what a password manager may put in it, and its error. */
const Input = ({
  s,
  name,
  send = false,
  ...field
}: { s: Start; name: SignUpField; /** The key sends an email. */ send?: boolean } & Omit<
  ComponentProps<typeof Field>,
  "value" | "onChange" | "error"
>) => {
  const last = s.fields.at(-1) === name
  const words = name === "displayName"
  return (
    <Field
      ref={(el: HTMLInputElement | null) => {
        s.refs.current[name] = el
      }}
      name={name}
      type={name === "email" ? "email" : "text"}
      enterKeyHint={!last ? "next" : send ? "send" : "go"}
      autoCapitalize={words ? "words" : "none"}
      {...(words ? {} : { autoCorrect: "off", spellCheck: false })}
      {...field}
      value={s.a[name]}
      onChange={(v) => s.change(name, v)}
      error={s.a.errors[name] ?? null}
      onKeyDown={(e) => {
        // Enter in the last field, or while a word is still being composed, is the browser's.
        if (e.key === "Enter" && !e.nativeEvent.isComposing && s.nextField(name)) e.preventDefault()
      }}
    />
  )
}

const Email = ({ s, ...field }: { s: Start; label?: string; hint?: string; send?: boolean; placeholder?: string }) => (
  <Input
    s={s}
    name="email"
    label={t("start.email")}
    inputMode="email"
    autoComplete="username"
    placeholder="name@example.com"
    {...field}
  />
)

const Password = ({ s, label, fresh = false }: { s: Start; label?: string; fresh?: boolean }) => {
  const [shown, setShown] = useState(false)
  return (
    <Input
      s={s}
      name="password"
      label={label ?? t("start.password")}
      type={shown ? "text" : "password"}
      autoComplete={fresh ? "new-password" : "current-password"}
      {...(fresh ? { hint: t("start.passwordHint") } : {})}
      inside={
        <IconButton
          label={t(shown ? "start.hidePassword" : "start.showPassword")}
          icon={shown ? "eyeOff" : "eye"}
          onClick={() => setShown(!shown)}
        />
      }
    />
  )
}

/** Tells a password manager whose new password this is, on a page that doesn't ask for the email again. */
const Owner = ({ email }: { email: string }) =>
  process.env.ONE_PLATFORM === "web" ? (
    <input type="email" name="username" autoComplete="username" value={email.trim()} readOnly hidden />
  ) : null

const InviteField = ({ s }: { s: Start }) => (
  <Input
    s={s}
    name="inviteCode"
    label={t("start.inviteLink")}
    inputMode="url"
    autoComplete="off"
    placeholder={"\u2066https://…/join/…\u2069"}
  />
)

const Code = ({ s, purpose }: { s: Start; purpose: EmailCodePurpose }) => {
  const now = useNow(1000)
  const wait = Math.ceil(((s.a.sent?.again ?? 0) - now) / 1000)
  return (
    <div className="flex flex-col gap-1">
      <Input s={s} name="emailCode" label={t("start.code")} code inputMode="numeric" autoComplete="one-time-code" />
      {wait > 0 ? (
        <p className="m-0 px-1 text-meta text-muted tabular-nums">{t("start.resendIn", { seconds: wait })}</p>
      ) : (
        <div>
          <TextButton label={t("start.resend")} disabled={s.a.busy} onClick={() => s.sendCode(purpose, {})} />
        </div>
      )}
    </div>
  )
}

const Submit = ({ s, label }: { s: Start; label: string }) => (
  <Button variant="main" wide type="submit" busy={s.a.busy}>
    {s.a.error?.offline ? t("start.tryAgain") : label}
  </Button>
)

const Going = ({ s }: { s: Start }) =>
  s.going ? <Joining view={s.going} person={s.linked?.kind === "person"} /> : null

/** On the last page of sign-up, where the server has policies. */
const Policies = ({ s }: { s: Start }) =>
  s.info.policiesVersion === null ? null : (
    <Agree
      ticked={s.a.oldEnough}
      onTick={(oldEnough) => s.patch({ oldEnough, unticked: false })}
      missing={s.a.unticked}
    />
  )

const page = (s: Start, label: string) => ({
  info: s.info,
  form: { label, onSubmit: s.submit },
  onBack: s.canGoBack ? s.goBack : undefined,
  language: s.a.email === "" && s.a.password === "" && s.a.inviteCode === "" && s.a.setupCode === "",
})

const ForgotLink = ({ s }: { s: Start }) => (
  <div className="-ms-1 -my-2">
    <TextButton label={t("start.forgot")} onClick={() => s.open("forgot", { password: "" })} />
  </div>
)

const SignIn = ({ s, line, deleting }: { s: Start; line: ReactNode; deleting: boolean }) => {
  const { info, a } = s
  const open = canSignUp(info, a.notOwner)
  const company = info.rules.mode === "workspace"
  return (
    <StartPage
      key="sign-in"
      {...page(s, t("start.signIn"))}
      art={company ? <ServerTile info={info} /> : <Going s={s} />}
      title={
        deleting
          ? t("del.signInTitle")
          : company && info.name
            ? t("start.backTo", { name: iso(info.name) })
            : t("start.backTitle")
      }
      sub={t("start.backSub")}
      acts={
        <>
          <Submit s={s} label={t("start.signIn")} />
          {deleting && s.askInvite ? <DeleteFromOutside email={a.email} password={a.password} /> : null}
          {open && !deleting ? (
            <Line words={t("start.newHere")} label={t("start.signUp")} onClick={() => s.open("sign-up")} />
          ) : null}
          {line}
        </>
      }
    >
      {s.auth.ended ? (
        <Notice text={t("start.ended")} />
      ) : open || Object.keys(a.errors).length > 0 ? null : (
        <Notice text={t("start.closed")} />
      )}
      <Failure s={s} />
      {s.setup ? <SetupCode s={s} /> : null}
      <Email s={s} />
      <Password s={s} />
      {s.askInvite ? <InviteField s={s} /> : null}
      <ForgotLink s={s} />
    </StartPage>
  )
}

const SetupCode = ({ s }: { s: Start }) => (
  <Input s={s} name="setupCode" label={t("start.setupCode")} hint={t("start.setupHint")} autoComplete="off" />
)

const Forgot = ({ s }: { s: Start }) => {
  if (!s.info.rules.email)
    return (
      <StartPage
        info={s.info}
        words
        onBack={s.goBack}
        art={<StartIcon name="key" />}
        title={t("start.noEmailTitle")}
        sub={t("start.noEmailSub")}
        acts={
          <Button variant="main" wide onClick={s.goBack}>
            {t("start.otherPassword")}
          </Button>
        }
      />
    )
  return s.a.resetting ? (
    <StartPage
      key="reset"
      {...page(s, t("start.checkEmail"))}
      title={t("start.checkEmail")}
      sub={t("start.codeMaybe", { email: iso(s.a.email.trim()) })}
      acts={<Submit s={s} label={t("start.saveIn")} />}
    >
      <Failure s={s} />
      <Owner email={s.a.email} />
      <Code s={s} purpose="reset" />
      <Password s={s} fresh label={t("start.newPassword")} />
    </StartPage>
  ) : (
    <StartPage
      key="forgot"
      {...page(s, t("start.forgotTitle"))}
      title={t("start.forgotTitle")}
      sub={t("start.forgotSub")}
      acts={<Submit s={s} label={t("start.sendCode")} />}
    >
      <Failure s={s} />
      <Email s={s} send />
    </StartPage>
  )
}

const SignUp = ({ s, line }: { s: Start; line: ReactNode }) => {
  const { info, a, step } = s
  const name = info.name === null ? serverName(info) : iso(info.name)
  const company = info.rules.mode === "workspace"
  // A key goes before a spread: after it, One's Android compiler has no code for it.
  const shared = page(s, t("start.signUp"))
  const joinName = s.going && s.linked?.kind !== "person" ? s.going.name : company ? info.name : null
  const finish = joinName ? t("start.join", { name: iso(joinName) }) : t("start.create")
  const signIn = <Line words={t("start.already")} label={t("start.signIn")} onClick={() => s.open("sign-in")} />
  // The door found no such account. A mistyped email looks the same, so the name page says which one it makes.
  const fromDoor = s.steps.includes("account")
  switch (step) {
    case "setup":
      return (
        <StartPage
          key={step}
          {...shared}
          art={<StartIcon name="key" />}
          title={t("start.setUp", { name })}
          sub={t("start.setUpSub")}
          acts={
            <>
              <Submit s={s} label={t("start.continue")} />
              {!company && info.rules.signUp !== "closed" ? (
                <Line
                  words={t("start.notOwner")}
                  label={t("start.signUp")}
                  onClick={() => s.open("sign-up", { notOwner: true })}
                />
              ) : null}
              {line}
            </>
          }
        >
          <Failure s={s} />
          <SetupCode s={s} />
        </StartPage>
      )
    case "invite":
      return (
        <StartPage
          key={step}
          {...shared}
          art={company ? <ServerTile info={info} /> : undefined}
          title={t("start.join", { name })}
          sub={t("start.inviteOnly")}
          acts={
            <>
              <Submit s={s} label={t("start.continue")} />
              {emailIsWayIn(info) && a.by !== "invite" ? (
                <Button wide onClick={() => s.patch({ by: "email", step: null, errors: {}, error: null })}>
                  {t("start.useWork")}
                </Button>
              ) : null}
              {signIn}
              {line}
            </>
          }
        >
          <Failure s={s} />
          <InviteField s={s} />
        </StartPage>
      )
    case "workEmail":
      return (
        <StartPage
          key={step}
          {...shared}
          art={company ? <ServerTile info={info} /> : undefined}
          title={t("start.join", { name })}
          sub={t("start.workSub", { name })}
          acts={
            <>
              <Submit s={s} label={t("start.sendCode")} />
              {a.by === "email" ? null : (
                <Button wide onClick={() => s.patch({ by: "invite", step: null, errors: {}, error: null })}>
                  {t("start.haveLink")}
                </Button>
              )}
              {signIn}
              {line}
            </>
          }
        >
          <Failure s={s} />
          <Email
            s={s}
            send
            label={t("start.workEmail")}
            placeholder={`name@${info.rules.emailDomains[0]}`}
            hint={t("start.workHint", { domains: domainsWords(info) })}
          />
        </StartPage>
      )
    case "code":
      return (
        <StartPage
          key={step}
          {...shared}
          title={t("start.checkEmail")}
          sub={t("start.codeSent", { email: iso(a.email.trim()) })}
          acts={<Submit s={s} label={t("start.continue")} />}
        >
          <Failure s={s} />
          <Code s={s} purpose="sign-up" />
        </StartPage>
      )
    case "last":
      return (
        <StartPage
          key={step}
          {...shared}
          art={company ? <ServerTile info={info} /> : undefined}
          title={t("start.lastTitle")}
          sub={t("start.lastSub", { email: iso(a.email.trim()) })}
          acts={<Submit s={s} label={finish} />}
        >
          <Failure s={s} />
          <Input s={s} name="displayName" label={t("start.name")} autoComplete="name" />
          <Owner email={a.email} />
          <Password s={s} fresh label={t("start.choosePassword")} />
          <Policies s={s} />
        </StartPage>
      )
    case "account":
      return (
        <StartPage
          key={step}
          {...shared}
          art={<Going s={s} />}
          title={t(s.setup ? "start.ownerTitle" : "start.doorTitle")}
          sub={t("start.doorSub")}
          acts={
            <>
              <Submit s={s} label={t("start.continue")} />
              {signIn}
              {line}
            </>
          }
        >
          <Failure s={s} />
          <Email s={s} />
          <Password s={s} fresh />
          <ForgotLink s={s} />
        </StartPage>
      )
    case "profile":
      return (
        <StartPage
          key={step}
          {...shared}
          art={<Going s={s} />}
          title={t("start.nameTitle")}
          sub={fromDoor ? t("start.newAccount", { email: iso(a.email.trim()) }) : t("start.nameSub")}
          acts={
            <>
              <Submit s={s} label={finish} />
              {a.ownHandle ? null : <Line label={t("start.handleOwn")} onClick={() => s.patch({ ownHandle: true })} />}
              {signIn}
            </>
          }
        >
          <Failure s={s} />
          <Input s={s} name="displayName" label={t("start.name")} autoComplete="name" />
          {a.ownHandle ? (
            <div className="flex flex-col gap-2">
              <Input
                s={s}
                name="handle"
                label={t("start.handle")}
                hint={t("start.handleHint")}
                before="@"
                autoComplete="off"
              />
              {a.errors.handle && a.handle.trim() !== "" ? (
                <div role="group" aria-label={t("start.handleIdeas")} className="flex flex-wrap gap-2">
                  {handleIdeas(a.handle, a.displayName).map((h) => (
                    <button
                      key={h}
                      type="button"
                      className="inline-flex min-h-hit items-center rounded-pill bg-accent-soft px-4 text-sub font-medium text-accent-text"
                      onClick={() => s.change("handle", h)}
                    >
                      {iso(`@${h}`)}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          <Policies s={s} />
        </StartPage>
      )
  }
}

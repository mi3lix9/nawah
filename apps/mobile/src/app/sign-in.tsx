import { type SignUpField, signInErrors, signUpErrors, signUpRequest } from "@nawah/client"
import { router } from "expo-router"
import { useEffect, useRef, useState } from "react"
import {
  AccessibilityInfo,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextInputInstance,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { serverHost } from "../accounts/accounts.ts"
import { useAccounts } from "../accounts/provider.tsx"
import { Button, ErrorText, Field, Icon } from "../components/ui.tsx"
import { peekInvite, takeInvite } from "../features/group/invite.ts"
import { Celebration } from "../features/onboarding/celebration.tsx"
import {
  backAction,
  celebrates,
  type FieldErrors,
  firstBad,
  formErrors,
  pick,
  stepOf,
} from "../features/onboarding/logic.ts"
import { Story } from "../features/onboarding/story.tsx"
import { t } from "../i18n/index.ts"
import { radius, useColors } from "../theme.ts"

type Stage = "welcome" | "sign-in" | "sign-up"
const STEP_FIELDS = { 1: ["email", "password"], 2: ["displayName", "handle"] } as const

/** Signed out: the welcome story, then sign in, or sign up in two steps; plus which server it signs in to. */
export default function SignIn() {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { state, server, defaultServerUrl, authenticate, resetServer, changeServer } = useAccounts()
  // Adding another account skips the welcome.
  const [stage, setStage] = useState<Stage>(state && state.accounts.length > 0 ? "sign-in" : "welcome")
  const [step, setStep] = useState<1 | 2>(1)
  const [f, setF] = useState({ email: "", password: "", handle: "", displayName: "" })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [party, setParty] = useState(false)
  const refs = {
    email: useRef<TextInputInstance>(null),
    password: useRef<TextInputInstance>(null),
    displayName: useRef<TextInputInstance>(null),
    handle: useRef<TextInputInstance>(null),
  }
  // Opened by an invite while signed out: sign in to the invite's server (if it answers; else keep this one).
  useEffect(() => {
    const target = peekInvite()?.server
    if (target && target !== server.url) changeServer(target).catch(() => {})
  }, [])
  useEffect(() => {
    if (!done) return
    router.dismissTo("/")
    // An invite sent the person here: open it now that they have an account.
    const invite = takeInvite()
    if (invite) {
      router.push({
        pathname: "/join/[code]",
        params: { code: invite.code, ...(invite.server ? { server: invite.server } : {}) },
      })
    }
  }, [done])

  const go = (next: Stage, nextStep: 1 | 2 = 1) => {
    setStage(next)
    setStep(nextStep)
    setErrors({})
    setError(null)
  }
  const back = () => {
    const to = backAction(party, stage, step)
    if (to === "app") setDone(true)
    else if (to === "step1") setStep(1)
    else go("welcome")
  }
  // Android's back button steps back through the stages before leaving.
  useEffect(() => {
    if (stage === "welcome") return
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (back(), true))
    return () => sub.remove()
  }, [stage, step, party])

  const checks = (form: typeof f): FieldErrors => (stage === "sign-up" ? signUpErrors(form) : signInErrors(form))
  /** Shows `found` under their fields, moves to the step that holds the first one and focuses it. */
  const show = (found: FieldErrors) => {
    setErrors(found)
    const k = firstBad(found)
    if (!k) return
    if (stage === "sign-up") setStep(stepOf(k))
    requestAnimationFrame(() => refs[k].current?.focus())
  }
  const field = (k: SignUpField) => ({
    ref: refs[k],
    value: f[k],
    error: errors[k],
    onChangeText: (v: string) => {
      setF({ ...f, [k]: v })
      if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }))
    },
    onBlur: () => {
      const e = checks(f)[k]
      if (f[k] !== "" && e) setErrors((x) => ({ ...x, [k]: e }))
    },
  })

  const next = () => {
    const found = pick(signUpErrors(f), STEP_FIELDS[1])
    if (firstBad(found)) return show(found)
    setStep(2)
    requestAnimationFrame(() => refs.displayName.current?.focus())
  }
  const submit = async () => {
    setError(null)
    const found = checks(f)
    if (firstBad(found)) return show(found)
    setBusy(true)
    try {
      const mode = stage === "sign-up" ? "sign-up" : "sign-in"
      await authenticate({ mode, ...f })
      resetServer()
      if (celebrates(mode, await AccessibilityInfo.isReduceMotionEnabled())) setParty(true)
      else setDone(true)
    } catch (e) {
      const r = formErrors(e)
      show(r.fields)
      setError(r.general)
      setBusy(false)
    }
  }

  if (stage === "welcome") return <Story onSignUp={() => go("sign-up")} onSignIn={() => go("sign-in")} />

  const up = stage === "sign-up"
  const passwordToggle = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={showPassword ? t("onboard.hidePassword") : t("onboard.showPassword")}
      hitSlop={8}
      onPress={() => setShowPassword(!showPassword)}
    >
      <Icon name={showPassword ? "eyeOff" : "eye"} size={20} color={c.muted} />
    </Pressable>
  )
  const handle = signUpRequest(f).handle

  return (
    <KeyboardAvoidingView behavior="padding" style={[s.screen, { backgroundColor: c.surface }]}>
      <ScrollView
        contentContainerStyle={[s.content, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("onboard.back")}
          hitSlop={8}
          onPress={back}
          style={s.back}
        >
          <Icon name="back" size={22} color={c.ink} />
        </Pressable>
        <View style={[s.card, { backgroundColor: c.bg, borderColor: c.rule }]}>
          {up ? (
            <View style={s.progress}>
              <Text style={[s.step, { color: c.muted }]}>{t("onboard.step", { n: String(step), total: "2" })}</Text>
              <View style={s.bars}>
                {[1, 2].map((n) => (
                  <View key={n} style={[s.bar, { backgroundColor: n <= step ? c.accent : c.ruleStrong }]} />
                ))}
              </View>
            </View>
          ) : (
            <Image source={require("../../assets/icon.png")} style={s.logo} />
          )}
          <View style={s.head}>
            <Text accessibilityRole="header" style={[s.h1, { color: c.ink }]}>
              {!up ? t("onboard.welcomeBack") : step === 1 ? t("onboard.accountTitle") : t("onboard.profileTitle")}
            </Text>
            <Text style={[s.sub, { color: c.muted }]}>
              {!up ? t("auth.sub") : step === 1 ? t("onboard.accountSub") : t("onboard.profileSub")}
            </Text>
          </View>
          {!up || step === 1 ? (
            <>
              <Field
                label={t("auth.email")}
                {...field("email")}
                autoComplete="email"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
                onSubmitEditing={() => refs.password.current?.focus()}
              />
              <Field
                label={t("auth.password")}
                {...field("password")}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={up ? "new-password" : "current-password"}
                returnKeyType={up ? "next" : "go"}
                onSubmitEditing={up ? next : submit}
                end={passwordToggle}
              />
            </>
          ) : (
            <>
              <Field
                label={t("auth.displayName")}
                {...field("displayName")}
                autoComplete="name"
                returnKeyType="next"
                onSubmitEditing={() => refs.handle.current?.focus()}
              />
              <View style={s.handle}>
                <Field
                  label={t("onboard.handleOptional")}
                  {...field("handle")}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="go"
                  onSubmitEditing={submit}
                />
                {errors.handle ? null : (
                  <Text style={[s.hint, { color: c.muted }]}>
                    {handle ? t("onboard.handleHint", { handle }) : t("onboard.handleAuto")}
                  </Text>
                )}
              </View>
            </>
          )}
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button
            label={
              busy
                ? t("auth.oneMoment")
                : !up
                  ? t("auth.signIn")
                  : step === 1
                    ? t("onboard.next")
                    : t("onboard.createAccount")
            }
            onPress={up && step === 1 ? next : submit}
            disabled={busy}
          />
          <Text style={[s.toggle, { color: c.muted }]}>
            {up ? t("auth.haveAccount") : t("auth.newHere")}
            <Text
              accessibilityRole="link"
              style={{ color: c.accent, fontWeight: "600" }}
              onPress={() => go(up ? "sign-in" : "sign-up")}
            >
              {up ? t("auth.signIn") : t("auth.signUp")}
            </Text>
          </Text>
        </View>
        <View style={[s.server, { backgroundColor: c.bg, borderColor: c.rule }]}>
          <View style={s.serverText}>
            <Text style={[s.serverLabel, { color: c.muted }]}>
              {server.url === defaultServerUrl ? t("auth.server") : t("auth.customServer")}
            </Text>
            <Text numberOfLines={1} style={[s.serverName, { color: c.ink }]}>
              {server.name ?? serverHost(server.url)}
            </Text>
          </View>
          <Text
            accessibilityRole="link"
            onPress={() => router.push("/change-server")}
            style={[s.link, { color: c.accent }]}
          >
            {t("server.change")}
          </Text>
        </View>
      </ScrollView>
      {party ? <Celebration name={f.displayName.trim()} onDone={() => setDone(true)} /> : null}
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", gap: 16, paddingHorizontal: 16 },
  back: { alignSelf: "flex-start", padding: 8 },
  card: { gap: 16, borderRadius: 24, borderWidth: 1, padding: 24 },
  logo: { width: 44, height: 44, borderRadius: 11 },
  progress: { gap: 8 },
  step: { fontSize: 13, fontWeight: "600" },
  bars: { flexDirection: "row", gap: 4 },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  head: { gap: 4 },
  h1: { fontSize: 24, fontWeight: "700" },
  sub: { fontSize: 14 },
  handle: { gap: 4 },
  hint: { fontSize: 13 },
  server: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: radius, padding: 12 },
  serverText: { flex: 1 },
  serverLabel: { fontSize: 12 },
  serverName: { fontSize: 15, fontWeight: "600" },
  link: { fontSize: 14, fontWeight: "600" },
  toggle: { textAlign: "center", fontSize: 14 },
})

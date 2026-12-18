import AsyncStorage from "@react-native-async-storage/async-storage"
import {
  layerReal,
  NawahClient,
  type NawahClientShape,
  probeServer,
  type SignUpForm,
  signInErrors,
  signUpErrors,
  signUpRequest,
  type TokenStore,
} from "@nawah/client"
import { Effect, Layer } from "effect"
import * as SecureStore from "expo-secure-store"
import { createContext, use, useEffect, useState, type ReactNode } from "react"
import { toast } from "../components/toast.tsx"
import { AuthError, fromAuthFailed } from "../features/onboarding/logic.ts"
import { t } from "../i18n/index.ts"
import { type Account, defaultServerUrl, makeAccounts, type AccountsState } from "./accounts.ts"

const accounts = makeAccounts({
  storage: AsyncStorage,
  secrets: SecureStore,
  defaultServerUrl: defaultServerUrl({ EXPO_PUBLIC_NAWAH_URL: process.env.EXPO_PUBLIC_NAWAH_URL }),
  endSession: (a) => withClient(a.serverUrl, accounts.tokens(a.id), (c) => c.signOut),
})

/**
 * `EXPO_PUBLIC_NAWAH_FAKE=1` (dev only): every account talks to one in-memory fake server (`@nawah/client/fake`),
 * signed in as its seed person with any password; it is gone when the app reloads. For trying the UI with no server.
 */
type Fake = typeof import("@nawah/client/fake")
const fake =
  __DEV__ && process.env.EXPO_PUBLIC_NAWAH_FAKE === "1"
    ? (() => {
        const m = require("@nawah/client/fake") as Fake
        return { layer: m.layerFake, db: new m.FakeDb() }
      })()
    : null
const clientLayer = (serverUrl: string, tokens: TokenStore) =>
  fake ? Layer.merge(fake.layer(fake.db), Layer.effectDiscard(tokens.set("fake"))) : layerReal(serverUrl, tokens)

/** One account's client, for the bridge. */
export const layerFor = (a: Account) => clientLayer(a.serverUrl, accounts.tokens(a.id))

/** Runs `f` against a server with a client that lives only as long as `f`. */
const withClient = <A, E>(serverUrl: string, tokens: TokenStore, f: (c: NawahClientShape) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    return yield* f(yield* NawahClient)
  }).pipe(Effect.provide(clientLayer(serverUrl, tokens)))

/** Rejects with the failure's own words, for the form. */
const run = <A, E extends { readonly message: string }>(e: Effect.Effect<A, E>) =>
  Effect.runPromise(e.pipe(Effect.mapError((x) => new Error(x.message))))

/** A stored session is gone only when the server says so; offline or slow keeps the account. */
const sessionGone = (a: Account) =>
  withClient(a.serverUrl, accounts.tokens(a.id), (c) => c.restore).pipe(
    Effect.map((person) => person === null),
    Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => Effect.succeed(false) }),
    Effect.orElseSucceed(() => false),
  )

type Server = { url: string; name: string | null }
export type AuthInput = { readonly mode: "sign-in" | "sign-up" } & SignUpForm

const useAccountsState = () => {
  const [state, setState] = useState<AccountsState | null>(null)
  // The server the next sign-in uses: the default unless the person changed it.
  const [server, setServer] = useState<Server>({ url: accounts.defaultServerUrl, name: null })
  const save = (e: Effect.Effect<AccountsState>) => Effect.runPromise(e).then(setState)
  const label = (a: Account) => accounts.label(a)
  /** The server refused this account's session: remove it and say so. */
  const end = (a: Account) => {
    toast(
      accounts.label(a) === a.person.displayName
        ? t("fail.session")
        : t("auth.endedFor", { account: accounts.label(a) }),
    )
    return save(accounts.signOut(a.id))
  }

  useEffect(() => {
    void Effect.runPromise(accounts.load).then((s) => {
      setState(s)
      // Restore every account in the background; drop the ones whose session is gone.
      for (const a of s.accounts) void Effect.runPromise(sessionGone(a)).then((gone) => void (gone && end(a)))
    })
  }, [])

  return {
    state,
    active: state?.accounts.find((a) => a.id === state.activeId) ?? null,
    label,
    defaultServerUrl: accounts.defaultServerUrl,
    server,
    resetServer: () => setServer({ url: accounts.defaultServerUrl, name: null }),
    /** Checks the address is a Nawah server; rejects with words for the sheet. */
    changeServer: async (input: string) => {
      const { url, info } = await run(probeServer(input))
      setServer({ url, name: info.name })
    },
    /** Signs in or up against `server` and makes that account active. Rejects with an `AuthError` for the form. */
    authenticate: async ({ mode, ...input }: AuthInput) => {
      const fields = mode === "sign-up" ? signUpErrors(input) : signInErrors(input)
      if (Object.keys(fields).length > 0) throw new AuthError(fields)
      let token: string | null = null
      const memory: TokenStore = { get: Effect.sync(() => token), set: (t) => Effect.sync(() => void (token = t)) }
      const person = await Effect.runPromise(
        withClient(server.url, memory, (c) =>
          mode === "sign-up"
            ? c.signUp(signUpRequest(input))
            : c.signIn({ email: input.email.trim(), password: input.password }),
        ).pipe(Effect.mapError(fromAuthFailed)),
      )
      if (token === null) throw new Error(t("fail.unexpected"))
      const { id, handle, displayName, avatarColor } = person
      await save(
        accounts.add({
          serverUrl: server.url,
          serverName: server.name,
          person: { id, handle, displayName, avatarColor },
          token,
        }),
      )
    },
    switchTo: (id: string) => save(accounts.switchTo(id)),
    /** Ends the server session (best effort) and removes the account from this phone. */
    signOut: (id: string) => save(accounts.signOut(id)),
    end,
  }
}

const Ctx = createContext<ReturnType<typeof useAccountsState> | null>(null)

export const AccountsProvider = ({ children }: { children: ReactNode }) => (
  <Ctx value={useAccountsState()}>{children}</Ctx>
)

export const useAccounts = () => {
  const c = use(Ctx)
  if (!c) throw new Error("useAccounts outside AccountsProvider")
  return c
}
